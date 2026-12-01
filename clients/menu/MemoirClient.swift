// The app as a Memoir v0.4 client: its own sign-in records and one transport,
// POST <endpoint>/v1/commands with the account credential the person gave the
// app. The client contract is the Memoir repository's clients/README.md and
// docs/custom-ui.md: account credential only, no administrator credential, no
// database, no `context` (so no AI reading session is opened), `ids: true`.
// The credential lives in the macOS Keychain; the record beside it in the
// app's support folder holds no secret. Nothing here logs a token or a header.
import Foundation
import Security

// The app's private folder (sign-in records, copy logs).
let menuStateDir = ProcessInfo.processInfo.environment["MEMOIR_MENU_STATE"]
    ?? NSHomeDirectory() + "/Library/Application Support/Memoir Menu"

// One sign-in record. The token is not here: it is in the Keychain under `name`.
struct Account: Codable, Equatable, Identifiable {
    var name: String            // the app's own alias for this connection, e.g. "personal"
    var label: String           // shown in the window, e.g. "Personal"
    var endpoint: String        // https://…/v1/commands, or http on loopback
    var identity: String? = nil // the memoir id the server answered at sign-in (pinned)
    var view: String? = nil     // "owner" or "external"
    var participant: String? = nil
    var id: String { name }
}

enum ClientError: Error, CustomStringConvertible {
    case badEndpoint(String), notSignedIn(String), http(Int, String, String?), transport(String), refused(String, String), identityChanged
    var description: String {
        switch self {
        case .badEndpoint(let s): return s
        case .notSignedIn(let n): return "No credential for \(n) in the Keychain. Sign in again in Settings."
        case .http(let code, let error, let message):
            switch (code, error) {
            case (401, _): return "The server refused this app's credential (unauthorized). Sign in again with a valid account credential."
            case (429, _): return "Too many refused attempts; the server asks to wait a minute."
            case (403, _): return "This account may not inspect that memoir."
            case (503, "memoir_unavailable"): return "The memoir is paused or not available right now."
            case (503, "memoir_busy"): return "The memoir is busy (updating); try again shortly."
            default: return "HTTP \(code) \(error)" + (message.map { ": \($0)" } ?? "")
            }
        case .transport(let s): return s
        case .refused(let e, let m): return "\(e): \(m)"
        case .identityChanged: return "This credential now answers for a different memoir than at sign-in. Sign in again to accept it."
        }
    }
}

// MARK: endpoint rules

enum Endpoint {
    // HTTPS anywhere, or HTTP on loopback only; the path ends in /v1/commands.
    static func validate(_ s: String) -> Result<URL, ClientError> {
        guard let u = URL(string: s.trimmingCharacters(in: .whitespacesAndNewlines)), let scheme = u.scheme?.lowercased(),
              let host = u.host?.lowercased(), u.user == nil, u.password == nil else {
            return .failure(.badEndpoint("Not a valid address: \(s)"))
        }
        let loopback = host == "localhost" || host == "::1" || host.hasPrefix("127.")
        guard scheme == "https" || (scheme == "http" && loopback) else {
            return .failure(.badEndpoint("Use https, or http only on this Mac (127.0.0.1 or localhost)."))
        }
        guard u.path.hasSuffix("/v1/commands") else {
            return .failure(.badEndpoint("The address must end in /v1/commands."))
        }
        return .success(u)
    }
}

// MARK: Keychain

enum Keychain {
    static let service = ProcessInfo.processInfo.environment["MEMOIR_MENU_KEYCHAIN_SERVICE"] ?? "Memoir Menu account credential"

    static func base(_ name: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: name]
    }

    // Read once per run, then kept in memory: every Keychain read can raise
    // macOS's access prompt, and status checks run every few minutes.
    private static var cache: [String: String] = [:]
    private static let lock = NSLock()

    static func token(_ name: String) -> String? {
        lock.lock(); defer { lock.unlock() }
        if let t = cache[name] { return t }
        var q = base(name)
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data,
              let t = String(data: d, encoding: .utf8) else { return nil }
        cache[name] = t
        return t
    }

    @discardableResult
    static func save(_ name: String, _ token: String) -> Bool {
        lock.lock(); defer { lock.unlock() }
        cache[name] = nil
        SecItemDelete(base(name) as CFDictionary)
        var q = base(name)
        q[kSecValueData as String] = Data(token.utf8)
        q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        q[kSecAttrLabel as String] = "Memoir Menu: \(name)"
        guard SecItemAdd(q as CFDictionary, nil) == errSecSuccess else { return false }
        cache[name] = token
        return true
    }

    static func delete(_ name: String) {
        lock.lock(); defer { lock.unlock() }
        cache[name] = nil
        SecItemDelete(base(name) as CFDictionary)
    }
}

// MARK: sign-in records

enum Accounts {
    static var file: String { menuStateDir + "/accounts.json" }

    static func load() -> [Account] {
        guard let d = FileManager.default.contents(atPath: file) else { return [] }
        return (try? JSONDecoder().decode([Account].self, from: d)) ?? []
    }

    static func store(_ accounts: [Account]) {
        let enc = JSONEncoder()
        enc.outputFormatting = [.prettyPrinted, .sortedKeys]
        guard let data = try? enc.encode(accounts) else { return }
        try? FileManager.default.createDirectory(atPath: menuStateDir, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        FileManager.default.createFile(atPath: file, contents: data, attributes: [.posixPermissions: 0o600])
    }

    static func validName(_ n: String) -> Bool {
        n != "system" && n.range(of: "^[a-zA-Z][a-zA-Z0-9_-]{0,63}$", options: .regularExpression) != nil
    }

    // Reads a connection file handed out by the server's administrator
    // (`connection.json` from unit-create or unit-access): {name, endpoint, token, identity?}
    // or {"connections": [ … ]}. Returns (name, endpoint, token) for each entry.
    static func parseConnectionFile(_ data: Data) -> [(name: String, endpoint: String, token: String)] {
        guard let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return [] }
        let entries = (j["connections"] as? [[String: Any]]) ?? [j]
        return entries.compactMap { e in
            guard let t = e["token"] as? String, let ep = e["endpoint"] as? String, !t.isEmpty else { return nil }
            return ((e["name"] as? String) ?? "memoir", ep, t)
        }
    }
}

// MARK: transport

// What `{"operation":"contract"}` answered.
struct Contract {
    var raw: [String: Any]
    var identity: String? { raw["identity"] as? String }
    var view: String? { raw["view"] as? String }
    var participant: String? { raw["participant"] as? String }
    var version: String? { raw["version"] as? String }
    var handshake: [String: Any] {
        ["api": raw["api"] ?? "0.4", "teaching": raw["teaching"] ?? "", "version": raw["version"] ?? NSNull()]
    }
}

final class NoRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)  // like the reference transport's redirect: 'error'
    }
}

final class MemoirClient {
    let account: Account
    let token: String
    let url: URL
    private var contract: Contract? = nil
    static let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 20
        c.httpCookieStorage = nil
        c.urlCache = nil
        return URLSession(configuration: c, delegate: NoRedirects(), delegateQueue: nil)
    }()

    init(account: Account, token: String) throws {
        guard case .success(let u) = Endpoint.validate(account.endpoint) else { throw ClientError.badEndpoint("Bad endpoint for \(account.label)") }
        self.account = account
        self.token = token
        self.url = u
    }

    // From a saved record: the token comes from the Keychain.
    static func forAccount(_ a: Account) throws -> MemoirClient {
        guard let t = Keychain.token(a.name) else { throw ClientError.notSignedIn(a.label) }
        return try MemoirClient(account: a, token: t)
    }

    // Is anything answering at the endpoint? A GET is refused with 400 JSON by a
    // v0.4 server before any credential check, so it never counts as a failed sign-in.
    static func probe(_ url: URL) async -> (up: Bool, detail: String) {
        var r = URLRequest(url: url)
        r.httpMethod = "GET"
        r.timeoutInterval = 8
        do {
            let (data, resp) = try await session.data(for: r)
            let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
            let err = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String
            if code == 400 && err != nil { return (true, "Memoir server answering") }
            if code == 503 { return (true, "Server answering, memoir unavailable (\(err ?? "503"))") }
            if code == 404 { return (false, "Something answers at this address, but not a Memoir command endpoint (404)") }
            return (code > 0, "Server answered HTTP \(code)")
        } catch {
            return (false, "No answer: \(error.localizedDescription)")
        }
    }

    private func post(_ body: [String: Any]) async throws -> [String: Any] {
        var r = URLRequest(url: url)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        r.httpBody = try JSONSerialization.data(withJSONObject: body)
        let data: Data, resp: URLResponse
        do { (data, resp) = try await MemoirClient.session.data(for: r) }
        catch { throw ClientError.transport("Cannot reach \(url.host ?? "the server"): \(error.localizedDescription)") }
        let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
        let j = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
        guard code == 200 else { throw ClientError.http(code, j["error"] as? String ?? "error", j["message"] as? String) }
        return j
    }

    func fetchContract(fresh: Bool = false) async throws -> Contract {
        if let c = contract, !fresh { return c }
        let j = try await post(["operation": "contract"])
        guard let res = j["result"] as? [String: Any], res["api"] as? String == "0.4" else {
            throw ClientError.transport("This server does not speak Memoir API 0.4.")
        }
        let c = Contract(raw: res)
        if let pinned = account.identity, let now = c.identity, pinned != now { throw ClientError.identityChanged }
        contract = c
        return c
    }

    // An account command (no context): returns the parsed JSON of the tool text.
    func command(_ name: String, _ args: [String: Any] = [:]) async throws -> [String: Any] {
        var args = args
        args["ids"] = true
        func send(_ c: Contract) async throws -> [String: Any] {
            try await post(["operation": "command", "contract": c.handshake, "alias": account.name,
                            "input": ["command": name, "arguments": args]])
        }
        var j: [String: Any]
        do { j = try await send(try await fetchContract()) }
        catch ClientError.http(400, "contract_mismatch", _) { j = try await send(try await fetchContract(fresh: true)) }
        let packet = j["result"] as? [String: Any] ?? [:]
        let tool = packet["result"] as? [String: Any] ?? [:]
        let text = ((tool["content"] as? [[String: Any]])?.first?["text"] as? String) ?? ""
        let parsed = (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any]
        if tool["isError"] as? Bool == true {
            throw ClientError.refused(parsed?["error"] as? String ?? "refused", parsed?["message"] as? String ?? clipText(text, 200))
        }
        return parsed ?? ["text": text]
    }

    // A top-level operation without a contract (reading_history, current_pages).
    func operation(_ op: String, _ fields: [String: Any] = [:]) async throws -> [String: Any] {
        var body = fields
        body["operation"] = op
        let j = try await post(body)
        return j["result"] as? [String: Any] ?? [:]
    }
}

func clipText(_ s: String, _ n: Int) -> String { s.count > n ? String(s.prefix(n - 1)) + "…" : s }
