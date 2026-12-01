// What the menu bar and the desktop window both show and do. Everything about
// Memoir comes from the server, through MemoirClient (POST /v1/commands with
// this app's own account credential): the `contract`, the `monitor` account
// command and the `reading_history` operation. Nothing on this Mac is
// inspected (no launchd, no service files, no other app's configuration), and
// nothing here starts, stops or changes a Memoir service. The only local work
// is the optional Obsidian copies, made by memoir-copies.mjs with the same
// credential passed on its standard input.
import AppKit
import Combine
import ServiceManagement

let info = Bundle.main.infoDictionary ?? [:]
// The copies script ships inside the app bundle (build.sh copies it to Resources).
let copiesScript = Bundle.main.path(forResource: "memoir-copies", ofType: "mjs") ?? (info["MemoirCopiesScript"] as? String ?? "")
let nodePath = info["MemoirNode"] as? String ?? "/opt/homebrew/bin/node"

// Test aids: MEMOIR_MENU_DUMP prints the menu as text, MEMOIR_APP_SNAPSHOTS
// renders the window's pages to PNG files. Both only read.
let dumpMode = ProcessInfo.processInfo.environment["MEMOIR_MENU_DUMP"] != nil
let snapshotDir = ProcessInfo.processInfo.environment["MEMOIR_APP_SNAPSHOTS"]
let testMode = dumpMode || snapshotDir != nil

// How the status row is coloured, worst last: fine, nothing to do yet,
// something to look at, something broken.
enum Level: Int, Comparable {
    case ok, info, warn, alert
    static func < (a: Level, b: Level) -> Bool { a.rawValue < b.rawValue }
}

// What the last check of one account found.
struct AccountState {
    var reachable: Bool? = nil
    var reachDetail = ""
    var contract: Contract? = nil
    var signInError: String? = nil
    var monitor: [String: Any]? = nil
    var monitorError: String? = nil
    var aiSessions: Int? = nil
    var lastAISession: Date? = nil
    var completedSaves: Int? = nil      // only asked when the processor is not seen running
    var checkedAt: Date? = nil

    var requests: [[String: Any]] { monitor?["requests"] as? [[String: Any]] ?? [] }
    var workers: [[String: Any]] { monitor?["workers"] as? [[String: Any]] ?? [] }
    var health: [String: Any] { monitor?["processingHealth"] as? [String: Any] ?? [:] }
    var healthState: String { health["state"] as? String ?? "unknown" }
    var processor: String { health["processor"] as? String ?? "unobserved" }
    var availability: String? { (monitor?["availability"] as? [String: Any])?["state"] as? String }
    var memoirName: String? { (monitor?["memoir"] as? [String: Any])?["name"] as? String }
}

// What the last checks found, across the accounts. Saves and scribe work count
// as writing; they move only while the server's processor runs.
struct Writing {
    var saves = 0, scribes = 0, moving = false, problem = false
    var stopped: [String] = []     // processor reported stopped with work waiting
    var unchecked: [String] = []   // could not be reached or refused the credential
    var active: Bool { saves + scribes > 0 }
}

// One setup step as the window and the menu show it.
struct StageState {
    var done: Bool
    var detail: String
    var facts: [String] = []   // what the app checked, and what it found, in plain words
}

// The strict minimum for Memoir to work, each step seen from the server.
enum SetupStep: Int, CaseIterable, Identifiable {
    case server, signedIn, aiHost, provider
    var id: Int { rawValue }
    var title: String {
        switch self {
        case .server: return "Memoir server reachable"
        case .signedIn: return "This app signed in"
        case .aiHost: return "AI host connected"
        case .provider: return "Processing provider set"
        }
    }
    var help: String {
        switch self {
        case .server: return "The address of your Memoir server's command endpoint answers."
        case .signedIn: return "This app holds its own account credential and the server accepts it."
        case .aiHost: return "An AI host (Claude Code, Claude desktop, Codex…) reads this memoir through the Memoir MCP client."
        case .provider: return "The server's processor runs with a provider, so sent saves get written into pages."
        }
    }
}

final class MemoirModel: ObservableObject {
    @Published var accounts: [Account] = Accounts.load()
    @Published var states: [String: AccountState] = [:]
    @Published var checking = false
    @Published var lastCheck: Date? = nil
    @Published var busy: String? = nil
    @Published var lastMessage: String? = nil
    @Published var status: [String: Any] = [:]     // the copies' manifests
    @Published var statusLoaded = false
    @Published var loginEnabled = SMAppService.mainApp.status == .enabled
    var nextCheck: Timer? = nil
    var atlasProcess: Process? = nil     // an Atlas this app started (MemoirViewers.swift)

    // MARK: checks (read-only server commands)

    func refreshActivity() {
        guard !checking else { return }
        checking = true
        let list = accounts
        Task {
            var found: [String: AccountState] = [:]
            await withTaskGroup(of: (String, AccountState).self) { group in
                for a in list { group.addTask { (a.name, await MemoirModel.check(a)) } }
                for await (name, s) in group { found[name] = s }
            }
            let result = found
            await MainActor.run {
                self.states = result
                self.lastCheck = Date()
                self.checking = false
                self.scheduleCheck()
            }
        }
    }

    // One account: reachability, contract, monitor, then the AI-session and
    // completed-save signals the setup needs. Each failure is kept, not thrown.
    static func check(_ a: Account) async -> AccountState {
        var s = AccountState()
        s.checkedAt = Date()
        guard case .success(let url) = Endpoint.validate(a.endpoint) else {
            s.reachable = false
            s.reachDetail = "Invalid address"
            return s
        }
        let probe = await MemoirClient.probe(url)
        s.reachable = probe.up
        s.reachDetail = probe.detail
        guard probe.up else { return s }
        let client: MemoirClient
        do { client = try MemoirClient.forAccount(a) } catch { s.signInError = "\(error)"; return s }
        do { s.contract = try await client.fetchContract() } catch { s.signInError = "\(error)"; return s }
        do { s.monitor = try await client.command("monitor", ["view": "open"]) } catch { s.monitorError = "\(error)" }
        // Test aid only: MEMOIR_MENU_FAKE_MONITOR=<file.json> overlays its keys
        // (requests, workers, processingHealth…) on the monitor answer, so a save
        // in progress can be shown without sending one.
        if testMode, let fake = ProcessInfo.processInfo.environment["MEMOIR_MENU_FAKE_MONITOR"],
           let d = FileManager.default.contents(atPath: fake), let j = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any] {
            var m = s.monitor ?? [:]
            for (k, v) in j { m[k] = v }
            s.monitor = m
            s.monitorError = nil
        }
        if let h = try? await client.operation("reading_history", ["limit": 1]) {
            let sessions = h["sessions"] as? [[String: Any]] ?? []
            s.aiSessions = sessions.count
            s.lastAISession = (sessions.first?["startedAt"] as? String).flatMap(parseISODate)
        }
        if s.processor != "running", let done = try? await client.command("monitor", ["view": "done"]) {
            s.completedSaves = (done["requests"] as? [[String: Any]] ?? []).filter { $0["status"] as? String == "completed" }.count
        }
        return s
    }

    // When the menu or the window opens: anything older than 30 s is checked again.
    func refreshIfStale() {
        if lastCheck.map({ Date().timeIntervalSince($0) > 30 }) ?? true { refreshActivity() }
    }

    // The light background check for the icon: one monitor per account every
    // 2 minutes, every 15 s while Memoir is writing (no inference, no session).
    func scheduleCheck() {
        nextCheck?.invalidate()
        guard !testMode, !accounts.isEmpty else { return }
        let interval: TimeInterval = writing().active ? 15 : 120
        let t = Timer(timeInterval: interval, repeats: false) { [weak self] _ in self?.refreshActivity() }
        t.tolerance = interval / 5
        RunLoop.main.add(t, forMode: .common)
        nextCheck = t
    }

    // MARK: health

    func writing() -> Writing {
        var w = Writing()
        for a in accounts {
            guard let s = states[a.name] else { continue }
            guard s.monitor != nil else { w.unchecked.append(a.label); continue }
            let saves = s.requests.count, scribes = s.workers.count
            w.saves += saves
            w.scribes += scribes
            if saves + scribes > 0 && s.processor != "stopped" { w.moving = true }
            if s.processor == "stopped" && saves + scribes > 0 { w.stopped.append(a.label) }
            if s.healthState != "no_recorded_problem" || s.availability != nil { w.problem = true }
        }
        return w
    }

    func level(_ a: Account) -> Level {
        guard let s = states[a.name] else { return .info }
        if s.reachable == false || s.signInError != nil { return .alert }
        guard s.monitor != nil else { return .warn }
        if s.processor == "stopped" && !(s.requests.isEmpty && s.workers.isEmpty) { return .alert }
        if s.healthState != "no_recorded_problem" || s.availability != nil { return .warn }
        return .ok
    }

    func memoirLevel() -> Level {
        if accounts.isEmpty { return .info }
        if states.isEmpty { return .info }
        return accounts.map(level).max() ?? .info
    }

    func level() -> Level { max(memoirLevel(), setupComplete() ? .ok : .info) }

    // The one-line answer to "is everything ok, is there something to do?".
    func statusLine(withSetup: Bool = true) -> String {
        var line = memoirLine()
        if withSetup, let p = setupProgress(), p.done < p.total, !accounts.isEmpty { line += " · Setup \(p.done) of \(p.total)" }
        return line
    }

    func memoirLine() -> String {
        if accounts.isEmpty { return "Not signed in · open Setup to connect" }
        if states.isEmpty { return "Checking…" }
        let down = accounts.filter { states[$0.name]?.reachable == false }.map(\.label)
        if !down.isEmpty { return "\(down.joined(separator: " and ")) server not reachable" }
        let refused = accounts.filter { states[$0.name]?.signInError != nil }.map(\.label)
        if !refused.isEmpty { return "\(refused.joined(separator: " and ")): sign-in refused" }
        let w = writing()
        var parts: [String] = []
        if w.saves > 0 { parts.append(w.saves == 1 ? "1 save" : "\(w.saves) saves") }
        if w.scribes > 0 { parts.append(w.scribes == 1 ? "1 scribe" : "\(w.scribes) scribes") }
        var line = !w.active ? "Memoir is running · all written" : "Memoir is " + (w.moving ? "writing" : "waiting") + " · " + parts.joined(separator: ", ")
        if !w.stopped.isEmpty {
            line = (w.stopped.count == 1 ? "\(w.stopped[0]) processor stopped" : "\(w.stopped.joined(separator: " and ")) processors stopped")
                + " · " + parts.joined(separator: ", ") + " waiting"
        }
        if !w.unchecked.isEmpty { line += " · \(w.unchecked.joined(separator: " and ")) not checked" }
        if w.problem { line += " · needs a look" }
        return line
    }

    func checkedTitle() -> String {
        if checking { return "Checking…" }
        if let at = lastCheck { return "Checked \(relative(at))" }
        return "Not checked yet"
    }

    // An account's activity in a few words ("all written", "2 saves waiting (processor stopped)").
    func summary(_ a: Account) -> String {
        guard let s = states[a.name] else { return "Not checked yet" }
        if s.reachable == false { return "Not reachable: \(s.reachDetail)" }
        if let e = s.signInError { return e }
        if let e = s.monitorError { return "Could not read activity: \(e)" }
        var parts: [String] = []
        let stopped = s.processor == "stopped"
        let doing = stopped ? "waiting (processor stopped)" : "in progress"
        let n = s.requests.count, k = s.workers.count
        if n > 0 { parts.append(n == 1 ? "1 save \(doing)" : "\(n) saves \(doing)") }
        if k > 0 { parts.append(k == 1 ? "1 scribe \(stopped ? "waiting" : "working")" : "\(k) scribes \(stopped ? "waiting" : "working")") }
        if s.healthState != "no_recorded_problem" { parts.append(healthLabel(s.healthState)) }
        if let av = s.availability { parts.append(av.replacingOccurrences(of: "_", with: " ")) }
        return parts.isEmpty ? "all written" : parts.joined(separator: " · ")
    }

    func healthLabel(_ state: String) -> String {
        switch state {
        case "no_recorded_problem": return "processing OK"
        case "retry_scheduled": return "retry scheduled"
        case "attention_required": return "needs attention"
        case "resource_paused": return "paused"
        case let s: return s.replacingOccurrences(of: "_", with: " ")
        }
    }

    // MARK: setup (4 steps, all seen from the server)

    // A step is done when any signed-in account shows it. nil until first checked.
    // `facts` say what the app checked and what the server answered, done or not.
    func stageState(_ step: SetupStep) -> StageState? {
        if accounts.isEmpty {
            return StageState(done: false, detail: step == .server || step == .signedIn ? "Add your server and credential in Settings" : "Waiting for sign-in")
        }
        let checked = accounts.compactMap { a in states[a.name].map { (a, $0) } }
        guard !checked.isEmpty else { return nil }
        let when = lastCheck.map { " (checked \(relative($0)))" } ?? ""
        switch step {
        case .server:
            if let (a, s) = checked.first(where: { $0.1.reachable == true }) {
                var facts = ["Asked \(a.endpoint) without any credential\(when); it answered as a Memoir server."]
                if let v = s.contract?.version ?? (s.monitor?["version"] as? String) { facts.append("Server version: \(v).") }
                if checked.count > 1 { facts += checked.dropFirst().map { "\($0.0.label): \($0.1.reachDetail)" } }
                return StageState(done: true, detail: "Your Memoir server at \(host(a)) answers", facts: facts)
            }
            return StageState(done: false, detail: checked.first.map { "\($0.0.label): \($0.1.reachDetail)" } ?? "Not reachable",
                              facts: checked.map { "Asked \($0.0.endpoint)\(when): \($0.1.reachDetail)." })
        case .signedIn:
            if let (a, s) = checked.first(where: { $0.1.contract != nil }) {
                let owner = s.contract?.view == "owner"
                var facts = ["The server accepted this app's credential for \(a.label)\(when), and answered for the memoir \(s.memoirName.map { "\"\($0)\"" } ?? "it was signed in to")."]
                facts.append(owner ? "Signed in as the owner: this app sees every account's saves and sessions."
                                   : "Signed in as a member: this app sees only this account's own saves and sessions.")
                facts.append("The credential stays in your macOS Keychain and is sent only to \(host(a)).")
                return StageState(done: true, detail: "\(a.label) signed in \(owner ? "as owner" : "as a member")", facts: facts)
            }
            return StageState(done: false, detail: checked.compactMap { $0.1.signInError }.first ?? "Not signed in yet")
        case .aiHost:
            if let (a, s) = checked.first(where: { ($0.1.aiSessions ?? 0) > 0 }) {
                let last = s.lastAISession.map { "started \(relativeDate($0))" } ?? "recorded"
                return StageState(done: true, detail: "An AI host reads \(a.label)",
                                  facts: ["The server's reading history for \(a.label) shows AI sessions; the last one \(last).",
                                          "That AI host reads this memoir through the Memoir MCP client and can send saves to it."])
            }
            if let (a, s) = checked.first(where: { !$0.1.requests.isEmpty }) {
                return StageState(done: true, detail: "Saves arriving in \(a.label)",
                                  facts: ["\(s.requests.count) save\(s.requests.count == 1 ? "" : "s") from an AI host \(s.requests.count == 1 ? "is" : "are") on the server, so an AI host is connected."])
            }
            return StageState(done: false, detail: "No AI session seen for this account yet. Add the Memoir MCP client to your AI host and start a session.",
                              facts: ["Looked at the server's reading history\(when): no AI session for \(checked.map(\.0.label).joined(separator: " or ")) yet."])
        case .provider:
            if let (a, s) = checked.first(where: { $0.1.processor == "running" }) {
                return StageState(done: true, detail: "\(a.label): processor running",
                                  facts: ["The server reports its processor running, with \(healthLabel(s.healthState))\(when).",
                                          "The processor gives each save to a scribe, an AI worker that writes it into pages, using the processing provider set on the server."])
            }
            if let (a, s) = checked.first(where: { ($0.1.completedSaves ?? 0) > 0 }) {
                return StageState(done: true, detail: "\(a.label): \(s.completedSaves!) saves written recently",
                                  facts: ["The server lists \(s.completedSaves!) recently written saves for \(a.label), so a provider has done the writing.",
                                          "The processor itself is \(processorWord(s.processor).lowercased()) right now."])
            }
            if let (a, s) = checked.first(where: { $0.1.processor == "stopped" }) {
                return StageState(done: false, detail: "\(a.label): processor stopped" + (s.requests.isEmpty ? "" : ", saves waiting"))
            }
            return StageState(done: false, detail: "No written save seen yet. Choose a processing provider on the server, then send a first save.")
        }
    }

    func host(_ a: Account) -> String { URL(string: a.endpoint)?.host ?? a.endpoint }

    func processorWord(_ p: String) -> String {
        ["running": "Running", "stopped": "Stopped", "unobserved": "Not observed by the server"][p] ?? p.capitalized
    }

    // MARK: requests for the AI assistant
    // The app never repairs or changes Memoir itself. Where a person needs help,
    // it writes out a request they can read, copy and paste into their AI assistant.

    let askFirst = "Do not restart, repair or change anything without asking me first."

    // Status needs a look: what the app saw, account by account.
    func troubleRequest() -> String {
        var lines = ["My Memoir Menu app (the Mac client of my Memoir server) says: \(memoirLine())."]
        for a in accounts {
            guard let s = states[a.name] else { continue }
            var l = "- \(a.label) (\(a.endpoint)): \(summary(a))"
            if s.monitor != nil {
                l += "; processor \(processorWord(s.processor).lowercased()), \(healthLabel(s.healthState))"
                if let m = s.health["message"] as? String, !m.isEmpty { l += " (\(clip(m, 160)))" }
            }
            lines.append(l)
        }
        lines.append("Please use your Memoir connection (for example the monitor command) to find out why, explain it to me in plain words, and tell me what to do. " + askFirst)
        return lines.joined(separator: "\n")
    }

    // A setup step that is not done yet: what to ask for, or nil when the app's own Settings are the fix.
    func setupRequest(_ step: SetupStep) -> String? {
        guard let a = accounts.first, stageState(step)?.done == false else { return nil }
        switch step {
        case .server:
            return "My Memoir Menu app cannot reach my Memoir server at \(a.endpoint) (\(states[a.name]?.reachDetail ?? "no answer")). Please help me find out whether the server is running and reachable from this Mac. " + askFirst
        case .signedIn:
            return nil
        case .aiHost:
            return "Please help me connect you to my Memoir server at \(a.endpoint) through the Memoir MCP client, so you can read my memoir and send saves. Explain each step, and ask me before changing any configuration."
        case .provider:
            return "My Memoir server at \(a.endpoint) has not written any save into pages yet (processor: \(processorWord(states[a.name]?.processor ?? "unobserved").lowercased())). Please help me check that a processing provider is set on the server and that its processor runs. " + askFirst
        }
    }

    // Every request the window shows right now, with where it appears (test aid and dump).
    func aiRequests() -> [(String, String)] {
        var r: [(String, String)] = []
        if memoirLevel() >= .warn { r.append(("Status", troubleRequest())) }
        for step in SetupStep.allCases { if let t = setupRequest(step) { r.append(("Setup \(step.rawValue + 1)", t)) } }
        return r
    }

    func setupProgress() -> (done: Int, total: Int)? {
        let states = SetupStep.allCases.map { stageState($0) }
        guard !states.contains(where: { $0 == nil }) else { return nil }
        return (states.filter { $0!.done }.count, SetupStep.allCases.count)
    }

    func setupComplete() -> Bool { setupProgress().map { $0.done == $0.total } ?? true }

    // MARK: sign-in

    // Verifies a credential with `contract`, then keeps it: token in the
    // Keychain, record (no secret) in the app's folder. Returns an error to show, or nil.
    @MainActor
    func signIn(name rawName: String, label: String, endpoint: String, token: String) async -> String? {
        let name = rawName.trimmingCharacters(in: .whitespaces)
        let token = token.trimmingCharacters(in: .whitespacesAndNewlines)
        guard Accounts.validName(name) else { return "The name must start with a letter and use only letters, digits, - or _ (not \"system\")." }
        guard !token.isEmpty, token.rangeOfCharacter(from: .whitespacesAndNewlines) == nil else { return "Paste the account credential (one line, no spaces)." }
        guard case .success(let url) = Endpoint.validate(endpoint) else {
            if case .failure(let e) = Endpoint.validate(endpoint) { return e.description }
            return "Invalid address"
        }
        let probe = await MemoirClient.probe(url)
        guard probe.up else { return probe.detail }
        var a = Account(name: name, label: label.isEmpty ? name.capitalized : label, endpoint: url.absoluteString)
        do {
            let c = try await MemoirClient(account: a, token: token).fetchContract()
            a.identity = c.identity
            a.view = c.view
            a.participant = c.participant
        } catch { return "\(error)" }
        guard Keychain.save(name, token) else { return "Could not save the credential in the Keychain." }
        accounts.removeAll { $0.name == name }
        accounts.append(a)
        Accounts.store(accounts)
        refreshActivity()
        return nil
    }

    func signOut(_ a: Account) {
        guard confirm("Sign out of \(a.label)?", "This app forgets its credential for \(a.label) (removed from the Keychain). The memoir, its local copy and your AI hosts are not touched.", "Sign Out") else { return }
        Keychain.delete(a.name)
        stopViewers()
        accounts.removeAll { $0.name == a.name }
        states[a.name] = nil
        Accounts.store(accounts)
    }

    // MARK: local copies (memoir-copies.mjs, credential on stdin)

    struct CopyResult {
        let json: [String: Any]
        var ok: Bool { json["ok"] as? Bool ?? false }
        var message: String { json["message"] as? String ?? "No result" }
    }

    func runCopies(_ args: [String], account: Account? = nil, completion: @escaping (CopyResult) -> Void) {
        var input: Data? = nil
        if let a = account {
            guard let token = Keychain.token(a.name) else { return completion(CopyResult(json: ["ok": false, "message": ClientError.notSignedIn(a.label).description])) }
            var cred: [String: Any] = ["name": a.name, "label": a.label, "endpoint": a.endpoint, "token": token]
            if let id = a.identity { cred["identity"] = id }
            input = try? JSONSerialization.data(withJSONObject: cred)
        }
        let process = Process()
        process.executableURL = URL(fileURLWithPath: nodePath)
        process.arguments = [copiesScript] + args
        let out = Pipe(), err = Pipe(), inp = Pipe()
        process.standardOutput = out
        process.standardError = err
        process.standardInput = inp
        process.terminationHandler = { _ in
            let text = String(decoding: out.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
            let line = text.split(separator: "\n").last.map(String.init) ?? ""
            var json = (try? JSONSerialization.jsonObject(with: Data(line.utf8))) as? [String: Any]
            if json == nil {
                let e = String(decoding: err.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
                json = ["ok": false, "message": "The copy script stopped: \(e.suffix(400))"]
            }
            DispatchQueue.main.async { completion(CopyResult(json: json!)) }
        }
        do {
            try process.run()
            if let input { inp.fileHandleForWriting.write(input) }
            try? inp.fileHandleForWriting.close()
        } catch {
            completion(CopyResult(json: ["ok": false, "message": "Cannot start Node at \(nodePath) (needed only for local copies): \(error.localizedDescription)"]))
        }
    }

    func refreshStatus() {
        runCopies(["status"]) { r in
            if r.ok { self.status = r.json }
            self.statusLoaded = true
        }
    }

    func copyPages(_ name: String) -> Int? { (status[name] as? [String: Any])?["pages"] as? Int }
    func copyUpdated(_ name: String) -> Date? { ((status[name] as? [String: Any])?["updatedAt"] as? String).flatMap(parseISODate) }

    func describe(_ name: String) -> String {
        guard let pages = copyPages(name), let date = copyUpdated(name) else { return "No local copy yet" }
        return "\(pages) pages · \(relative(date))"
    }

    var copiesRoot: String { status["root"] as? String ?? (NSHomeDirectory() + "/Documents/Memoir") }

    func vaultPath(_ a: Account) -> String {
        if let path = (status[a.name] as? [String: Any])?["vault"] as? String { return path }
        return copiesRoot + "/Memoir " + a.label
    }

    // Runs one copy step; a page edited in the local copy asks before replacing.
    func copyStep(_ label: String, _ args: [String], _ a: Account, alertOnFailure: Bool = true, then: (() -> Void)? = nil) {
        guard busy == nil else { return }
        busy = label
        func finish(_ failure: String?) {
            busy = nil
            lastMessage = failure
            refreshStatus()
            if let failure, alertOnFailure { alert("Memoir", failure) }
            then?()
        }
        runCopies(args, account: a) { r in
            if r.ok { return finish(nil) }
            guard r.json["needsConfirmation"] as? Bool == true else { return finish(r.message) }
            let edited = (r.json["edited"] as? [String] ?? []).prefix(8).joined(separator: "\n")
            guard self.confirm("Local edits in your Obsidian copy", "\(r.message)\n\n\(edited)", "Update anyway") else { return finish(nil) }
            self.runCopies(args + ["--replace-edited"], account: a) { r2 in finish(r2.ok ? nil : r2.message) }
        }
    }

    // Opening a memoir refreshes its local copy, then opens it in Obsidian. If
    // the server can't be reached, the existing copy still opens.
    func openVault(_ a: Account) {
        copyStep("Updating \(a.label)", ["update", a.name], a, alertOnFailure: false) { [self] in
            let path = vaultPath(a)
            guard FileManager.default.fileExists(atPath: path + "/index.md") else {
                alert("Memoir", "The \(a.label) copy could not be made.\n\n\(lastMessage ?? "")")
                return
            }
            openInObsidian(path, "index.md")
        }
    }

    func exportOne(_ a: Account) {
        guard busy == nil, confirm("Complete export", "This downloads the full \(a.label) memoir with page history and every source into a new folder under \(tildePath(copiesRoot))/.exports (opened in Finder when done). It can take a few minutes.", "Export") else { return }
        copyStep("Exporting \(a.label)", ["export", a.name], a) { self.showExports() }
    }

    func openInObsidian(_ vault: String, _ note: String) {
        if ObsidianVaults.isRegistered(vault) || ObsidianVaults.register(vault) {
            var c = URLComponents(string: "obsidian://open")!
            c.queryItems = [URLQueryItem(name: "path", value: vault + "/" + note)]
            NSWorkspace.shared.open(c.url!)
        } else {
            alert("One-time step in Obsidian",
                  "Obsidian is running, so this vault can't be added to it automatically.\n\nIn Obsidian choose Open another vault, then Open folder as vault, and pick the folder now shown in Finder. Next time, this app opens it directly.")
            NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: vault)])
        }
    }

    func showExports() {
        let exports = copiesRoot + "/.exports"
        try? FileManager.default.createDirectory(atPath: exports, withIntermediateDirectories: true)
        NSWorkspace.shared.open(URL(fileURLWithPath: exports))
    }

    // MARK: small actions

    func reveal(_ path: String) {
        if FileManager.default.fileExists(atPath: path) { NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: path)]) }
        else { NSWorkspace.shared.open(URL(fileURLWithPath: (path as NSString).deletingLastPathComponent)) }
    }

    func copy(_ text: String) {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
    }

    // Something to do: the app never changes Memoir itself, so it hands a
    // request to the person's AI assistant instead.
    func copyRequest() { copy(troubleRequest()) }

    func toggleLogin() {
        do {
            if SMAppService.mainApp.status == .enabled { try SMAppService.mainApp.unregister() }
            else { try SMAppService.mainApp.register() }
        } catch { alert("Open at login", error.localizedDescription) }
        loginEnabled = SMAppService.mainApp.status == .enabled
    }

    func alert(_ title: String, _ text: String) {
        NSApp.activate(ignoringOtherApps: true)
        let a = NSAlert()
        a.messageText = title
        a.informativeText = text
        a.window.level = .modalPanel  // never behind the Memoir window
        a.runModal()
    }

    func confirm(_ title: String, _ text: String, _ ok: String) -> Bool {
        NSApp.activate(ignoringOtherApps: true)
        let a = NSAlert()
        a.messageText = title
        a.informativeText = text
        a.addButton(withTitle: ok)
        a.addButton(withTitle: "Cancel")
        a.window.level = .modalPanel  // never behind the Memoir window
        return a.runModal() == .alertFirstButtonReturn
    }
}

// MARK: formatting

func clip(_ s: String, _ n: Int) -> String { clipText(s, n) }

// "2 hr. ago", "just now".
func relative(_ d: Date) -> String {
    if Date().timeIntervalSince(d) < 60 { return "just now" }
    let rel = RelativeDateTimeFormatter()
    rel.unitsStyle = .short
    return rel.localizedString(for: d, relativeTo: Date())
}

// "1 day ago", "just now".
func relativeDate(_ d: Date) -> String {
    if Date().timeIntervalSince(d) < 60 { return "just now" }
    let rel = RelativeDateTimeFormatter()
    rel.unitsStyle = .full
    return rel.localizedString(for: d, relativeTo: Date())
}

func parseISODate(_ s: String) -> Date? {
    ISO8601DateFormatter.withFractions.date(from: s) ?? ISO8601DateFormatter().date(from: s)
}

func tildePath(_ p: String) -> String { p.replacingOccurrences(of: NSHomeDirectory(), with: "~") }

// Obsidian keeps its vault list in obsidian.json. It rewrites that file while
// running, so a vault is only added when Obsidian is closed.
enum ObsidianVaults {
    static let file = NSHomeDirectory() + "/Library/Application Support/obsidian/obsidian.json"

    static func load() -> [String: Any]? {
        guard let d = FileManager.default.contents(atPath: file) else { return nil }
        return (try? JSONSerialization.jsonObject(with: d)) as? [String: Any]
    }

    static func isRegistered(_ path: String) -> Bool {
        let vaults = load()?["vaults"] as? [String: [String: Any]] ?? [:]
        return vaults.values.contains { ($0["path"] as? String) == path }
    }

    static func register(_ path: String) -> Bool {
        let running = !NSRunningApplication.runningApplications(withBundleIdentifier: "md.obsidian").isEmpty
        guard !running, var root = load() else { return false }
        var vaults = root["vaults"] as? [String: Any] ?? [:]
        let id = (0..<8).map { _ in String(format: "%02x", UInt8.random(in: 0...255)) }.joined()
        vaults[id] = ["path": path, "ts": Int(Date().timeIntervalSince1970 * 1000)]
        root["vaults"] = vaults
        guard let data = try? JSONSerialization.data(withJSONObject: root) else { return false }
        return FileManager.default.createFile(atPath: file, contents: data)
    }
}

extension ISO8601DateFormatter {
    static let withFractions: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
}
