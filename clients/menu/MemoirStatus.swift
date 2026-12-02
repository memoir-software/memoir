// Memoir Menu's only connection to Memoir: the status report of status.mjs.
// The app runs `<node> <status script> --settings <settings file>` and decodes
// the one JSON object it prints. The script selects accounts and asks the
// server the way Orb, Atlas and the Obsidian export do: a private settings
// file naming accounts in the private accounts file the Memoir clients on this
// Mac share, and the clients' common transport with its placement proof.
// This app holds no credential, makes no network call and never sees a token:
// the report carries none. Every problem in the report is a fixed code, which
// this file turns into the app's own sentences.
import Foundation

// MARK: test aids (only in a build made with ./build.sh --test-aids)

#if TESTAIDS
// The only place the app reads its environment, and only in a test build.
// MEMOIR_MENU_DUMP prints the menu and the pages' wording as text;
// MEMOIR_APP_SNAPSHOTS=<folder> renders the window's pages to PNG files;
// MEMOIR_MENU_FAKE_MONITOR=<file.json> lays its keys over each monitor answer;
// MEMOIR_MENU_SETTINGS and MEMOIR_MENU_STATUS replace the settings file and the
// status script; MEMOIR_MENU_HOME replaces the home folder where the installed
// viewers and the Obsidian launcher are looked for.
enum TestAids {
    static let environment = ProcessInfo.processInfo.environment
    static let dump = environment["MEMOIR_MENU_DUMP"]
    static let snapshots = environment["MEMOIR_APP_SNAPSHOTS"]
    static let fakeMonitor = environment["MEMOIR_MENU_FAKE_MONITOR"]
    static let settings = environment["MEMOIR_MENU_SETTINGS"]
    static let status = environment["MEMOIR_MENU_STATUS"]
    static let home = environment["MEMOIR_MENU_HOME"]
    static var on: Bool { dump != nil || snapshots != nil }
}
let testMode = TestAids.on
#else
let testMode = false
#endif

// MARK: where things are (Info.plist keys written by build.sh)

enum Config {
    private static let info = Bundle.main.infoDictionary ?? [:]
    private static func key(_ name: String) -> String? {
        (info[name] as? String).flatMap { $0.isEmpty ? nil : $0 }
    }

    // MemoirNode: the Node 24 that runs the status script.
    static let node = key("MemoirNode") ?? ""

    // MemoirMenuStatus: absent means the script build.sh built into the app.
    static let statusScript: String = {
        #if TESTAIDS
        if let s = TestAids.status { return s }
        #endif
        return key("MemoirMenuStatus") ?? (Bundle.main.resourcePath ?? "") + "/menu/clients/menu/status.mjs"
    }()

    // MemoirMenuSettings: absent means where the Mac installer keeps each
    // client's settings. The tilde is expanded here, at run time.
    static let settings: String = {
        #if TESTAIDS
        if let s = TestAids.settings { return (s as NSString).expandingTildeInPath }
        #endif
        return ((key("MemoirMenuSettings") ?? "~/.memoir-mac/client-settings/menu.json") as NSString).expandingTildeInPath
    }()

    #if TESTAIDS
    // True when nothing names a settings file, so the installed client's would be read.
    static var usesInstalledSettings: Bool { TestAids.settings == nil && key("MemoirMenuSettings") == nil }
    #endif

    // The home folder the Mac installation uses (~/Applications, ~/.memoir-mac).
    static let home: String = {
        #if TESTAIDS
        if let h = TestAids.home { return h }
        #endif
        return NSHomeDirectory()
    }()

    // MemoirObsidian: the Mac installation's launcher for one refresh of the
    // Obsidian vault. Absent means the default installation folder.
    static let obsidianLauncher: String = {
        #if TESTAIDS
        if let h = TestAids.home { return h + "/.memoir-mac/current/obsidian" }
        #endif
        return ((key("MemoirObsidian") ?? "~/.memoir-mac/current/obsidian") as NSString).expandingTildeInPath
    }()
}

// MARK: running a child process

struct ChildResult {
    var exit: Int32? = nil      // nil when it could not start or was stopped
    var out = Data()
    var err = Data()
    var failure: String? = nil  // "start", "timeout" or "too_large"
    var startError = ""

    func lastLine(_ data: Data) -> String? {
        String(decoding: data, as: UTF8.self).split(whereSeparator: \.isNewline)
            .map { $0.trimmingCharacters(in: .whitespaces) }.last { !$0.isEmpty }
    }
}

enum Child {
    // Nothing of the app's own environment reaches a child.
    static var environment: [String: String] {
        ["HOME": NSHomeDirectory(), "PATH": "/usr/bin:/bin", "TMPDIR": NSTemporaryDirectory()]
    }

    // Runs `executable` with an argument array and the minimal environment, and
    // reads its output while it runs, so a large answer never blocks it. Gives
    // up after `seconds`. Standard output beyond `limit` bytes is a failure, or
    // with `keepTail` only the end is kept. Blocks: call it off the main thread.
    static func run(_ executable: String, _ arguments: [String], seconds: TimeInterval, limit: Int, keepTail: Bool = false) -> ChildResult {
        var result = ChildResult()
        let process = Process()
        process.executableURL = URL(fileURLWithPath: executable)
        process.arguments = arguments
        process.environment = environment
        process.standardInput = FileHandle.nullDevice
        let out = Pipe(), err = Pipe()
        process.standardOutput = out
        process.standardError = err
        do { try process.run() } catch {
            result.failure = "start"
            result.startError = error.localizedDescription
            return result
        }
        let deadline = Date().addingTimeInterval(seconds)
        let descriptors = [out.fileHandleForReading.fileDescriptor, err.fileHandleForReading.fileDescriptor]
        var open = [true, true]
        var buffer = [UInt8](repeating: 0, count: 64 * 1024)
        reading: while open[0] || open[1] {
            let left = deadline.timeIntervalSinceNow
            if left <= 0 { result.failure = "timeout"; break }
            var polled = (0..<2).map { pollfd(fd: open[$0] ? descriptors[$0] : -1, events: Int16(POLLIN), revents: 0) }
            let ready = poll(&polled, 2, Int32(min(left, 1) * 1000) + 1)
            if ready < 0 && errno != EINTR { break }
            if ready <= 0 { continue }
            for i in 0..<2 where open[i] && polled[i].revents != 0 {
                let got = read(descriptors[i], &buffer, buffer.count)
                if got > 0 {
                    if i == 0 {
                        result.out.append(contentsOf: buffer[0..<got])
                        if result.out.count > limit {
                            if keepTail { result.out = Data(result.out.suffix(limit / 2)) }
                            else { result.failure = "too_large"; break reading }
                        }
                    } else {
                        result.err.append(contentsOf: buffer[0..<got])
                        if result.err.count > 64 * 1024 { result.err = Data(result.err.suffix(32 * 1024)) }
                    }
                } else if got == 0 || (errno != EINTR && errno != EAGAIN) {
                    open[i] = false
                }
            }
        }
        // Both ends closed: the child is finishing. Otherwise it is stopped.
        while result.failure == nil && process.isRunning {
            if deadline.timeIntervalSinceNow <= 0 { result.failure = "timeout"; break }
            usleep(20_000)
        }
        if result.failure != nil && process.isRunning {
            process.terminate()
            let patience = Date().addingTimeInterval(2)
            while process.isRunning && Date() < patience { usleep(20_000) }
            if process.isRunning { kill(process.processIdentifier, SIGKILL) }
        }
        while process.isRunning { usleep(20_000) }
        if result.failure == nil && process.terminationReason == .exit { result.exit = process.terminationStatus }
        return result
    }
}

// MARK: the status report

// One account the settings file selects. Its label is its name.
struct Account: Identifiable, Equatable {
    var name: String
    var endpoint: String        // https://…/v1/commands, or http on loopback
    var host: String
    var placementProof = false  // the endpoint is proved by signature before the credential is sent
    var id: String { name }
}

// What the server's contract said about the account.
struct Contract {
    var identity: String? = nil
    var view: String? = nil     // "owner" or "external"
    var participant: String? = nil
    var version: String? = nil
}

// What the last check of one account found.
struct AccountState {
    var reachable: Bool? = nil
    var reach: String? = nil            // "memoir", "memoir_unavailable", "not_memoir" or "no_answer"
    var httpStatus: Int? = nil          // only with "not_memoir"
    var contract: Contract? = nil
    var signInError: String? = nil      // a code
    var monitor: [String: Any]? = nil
    var monitorError: String? = nil     // a code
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
    var answersAsMemoir: Bool { reach == "memoir" || reach == "memoir_unavailable" }
    var waiting: Bool { !(requests.isEmpty && workers.isEmpty) }
    // The server answers and nothing is waiting, but nothing would be processed.
    var idleStopped: Bool { monitor != nil && processor == "stopped" && !waiting }
}

struct StatusReport {
    var settings: String
    var accountsFile: String? = nil
    var error: String? = nil            // "settings_missing" or "settings_invalid"
    var accounts: [Account] = []
    var states: [String: AccountState] = [:]
}

// The status script itself did not give a report. `sentence` is the app's own
// wording; `detail` is the script's last error line, shown on a page only.
struct CheckFailure {
    var sentence: String
    var detail: String? = nil
}

enum StatusOutcome {
    case report(StatusReport)
    case failed(CheckFailure)
}

enum StatusScript {
    static let format = "memoir-menu-status-1"
    static let seconds: TimeInterval = 90
    static let limit = 64 * 1024 * 1024

    // Blocks for at most 90 seconds: call it off the main thread.
    static func run() -> StatusOutcome {
        let files = FileManager.default
        guard !Config.node.isEmpty else {
            return .failed(CheckFailure(sentence: "This copy of Memoir Menu was built without the path of Node. Build it again with build.sh."))
        }
        guard files.isExecutableFile(atPath: Config.node) else {
            return .failed(CheckFailure(sentence: "Node 24 was not found at \(Config.node). Install Node 24 there, or build Memoir Menu again with MEMOIR_NODE."))
        }
        guard files.fileExists(atPath: Config.statusScript) else {
            return .failed(CheckFailure(sentence: "This copy of Memoir Menu has no status script (\(tildePath(Config.statusScript))). Build it again with build.sh."))
        }
        let r = Child.run(Config.node, [Config.statusScript, "--settings", Config.settings], seconds: seconds, limit: limit)
        switch r.failure {
        case "start": return .failed(CheckFailure(sentence: "Node could not be started at \(Config.node).", detail: r.startError))
        case "timeout": return .failed(CheckFailure(sentence: "The status check did not finish within \(Int(seconds)) seconds, so it was stopped."))
        case "too_large": return .failed(CheckFailure(sentence: "The status check printed more than this app accepts, so it was stopped."))
        default: break
        }
        // It prints its JSON also when it exits 1. Exit 2, or no JSON, means the script failed.
        if let exit = r.exit, exit == 0 || exit == 1, var report = decode(r.out) {
            #if TESTAIDS
            overlayFakeMonitor(&report)
            #endif
            return .report(report)
        }
        let how = r.exit.map { "exit \($0)" } ?? "stopped by a signal"
        return .failed(CheckFailure(sentence: "The status script stopped without a report (\(how)).", detail: r.lastLine(r.err).map { clipText($0, 200) }))
    }

    // A lower-case identifier, as the script's own rule: anything else is not a code.
    static func code(_ value: Any?) -> String? {
        guard let s = value as? String, s.range(of: "^[a-z][a-z0-9_]{0,63}$", options: .regularExpression) != nil else { return nil }
        return s
    }

    static func decode(_ data: Data) -> StatusReport? {
        guard let j = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any], j["format"] as? String == format,
              let settings = j["settings"] as? String, let list = j["accounts"] as? [[String: Any]] else { return nil }
        var report = StatusReport(settings: settings, accountsFile: j["accountsFile"] as? String, error: code(j["error"]))
        if j["error"] != nil && !(j["error"] is NSNull) && report.error == nil { report.error = "settings_invalid" }
        for a in list {
            guard let name = a["name"] as? String, let endpoint = a["endpoint"] as? String,
                  !report.accounts.contains(where: { $0.name == name }) else { continue }
            report.accounts.append(Account(name: name, endpoint: endpoint,
                                           host: a["host"] as? String ?? URL(string: endpoint)?.host ?? endpoint,
                                           placementProof: a["placementProof"] as? Bool ?? false))
            var s = AccountState()
            s.reachable = a["reachable"] as? Bool
            s.reach = code(a["reach"])
            s.httpStatus = (a["httpStatus"] as? Int).flatMap { (100...599).contains($0) ? $0 : nil }
            if let c = a["contract"] as? [String: Any] {
                s.contract = Contract(identity: c["identity"] as? String, view: code(c["view"]),
                                      participant: c["participant"] as? String, version: c["version"] as? String)
            }
            func problem(_ key: String) -> String? {
                guard let v = a[key], !(v is NSNull) else { return nil }
                return code(v) ?? "invalid_response"
            }
            s.signInError = problem("signInError")
            s.monitor = a["monitor"] as? [String: Any]
            s.monitorError = problem("monitorError")
            s.aiSessions = a["aiSessions"] as? Int
            s.lastAISession = (a["lastAISession"] as? String).flatMap(parseISODate)
            s.completedSaves = a["completedSaves"] as? Int
            s.checkedAt = (a["checkedAt"] as? String).flatMap(parseISODate)
            report.states[name] = s
        }
        // A usable settings file always names at least one account.
        if report.error == nil && report.accounts.isEmpty { report.error = "settings_invalid" }
        return report
    }

    #if TESTAIDS
    // MEMOIR_MENU_FAKE_MONITOR=<file.json>, with a test aid on: its keys
    // (requests, workers, processingHealth…) are laid over each monitor answer,
    // so a save in progress can be shown without sending one.
    static func overlayFakeMonitor(_ report: inout StatusReport) {
        guard testMode, let file = TestAids.fakeMonitor, let d = FileManager.default.contents(atPath: file),
              let fake = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any] else { return }
        for a in report.accounts {
            guard var s = report.states[a.name], s.contract != nil else { continue }
            var m = s.monitor ?? [:]
            for (k, v) in fake { m[k] = v }
            s.monitor = m
            s.monitorError = nil
            report.states[a.name] = s
        }
    }
    #endif
}

// MARK: the app's own sentences for codes and states
// Server text never goes into a request for the AI assistant: with
// `request: true` a value this app has no sentence for is not repeated.

enum Words {
    // What a problem code means, as one sentence.
    static func sentence(_ code: String, request: Bool = false) -> String {
        switch code {
        case "unauthorized": return "The server refused this account's credential (unauthorized)."
        case "rate_limited", "http_429", "slow_down": return "Too many refused attempts; the server asks to wait a minute."
        case "forbidden", "access_denied", "http_403": return "This account may not inspect that memoir."
        case "memoir_unavailable": return "The memoir is paused or not available right now."
        case "memoir_busy": return "The memoir is busy (updating); try again shortly."
        case "unavailable", "backend_unavailable", "upstream_unavailable": return "The server answered that it is not available right now."
        case "identity_changed": return "This account now answers for a different memoir than the one its accounts file names."
        case "unsupported_api": return "This server does not speak Memoir API 0.4."
        case "timeout": return "The server did not answer in time."
        case "unreachable": return "The server could not be reached."
        case "lifecycle_endpoint_unavailable": return "The endpoint did not prove by signature that it is this memoir, so the credential was not sent to it."
        case "lifecycle_endpoint_proof": return "The endpoint did not prove by signature that it is this memoir, so the credential was not sent to it."
        case "check_failed": return "This account could not be checked."
        case "lifecycle_deleted": return "Signed evidence says this memoir was permanently deleted."
        case "invalid_response": return "The server's answer could not be read."
        case "response_too_large": return "The server's answer was too large to read."
        default: break
        }
        if code.hasPrefix("lifecycle_") { return "The account's signed route to its memoir could not be used, so the credential was not sent." }
        if code.hasPrefix("http_"), let status = Int(code.dropFirst(5)), (100...599).contains(status) {
            return (200...299).contains(status) ? "The server's answer could not be read." : "The server answered with an error (HTTP \(status))."
        }
        return request ? "The server answered with a code this app has no sentence for." : "The server answered \(code)."
    }

    // The same, in a few words, for the status line.
    static func short(_ code: String) -> String {
        switch code {
        case "unauthorized": return "credential refused"
        case "memoir_unavailable": return "memoir not available"
        case "memoir_busy": return "memoir busy"
        case "timeout": return "no answer in time"
        case "unreachable": return "server not reachable"
        case "identity_changed": return "answers for a different memoir"
        case "unsupported_api": return "not Memoir API 0.4"
        default: return code.hasPrefix("lifecycle_") ? "endpoint not proved" : "account not accepted"
        }
    }

    // What the question asked without any credential found at the address.
    static func reach(_ s: AccountState) -> String {
        switch s.reach {
        case "memoir": return "A Memoir server answers"
        case "memoir_unavailable": return "A Memoir server answers, but the memoir is not available right now"
        case "not_memoir": return "Something answers at this address, but not as a Memoir command endpoint" + (s.httpStatus.map { " (HTTP \($0))" } ?? "")
        case "no_answer": return "No answer"
        default: return "Not checked"
        }
    }

    static func health(_ state: String, request: Bool = false) -> String {
        switch state {
        case "no_recorded_problem": return "no problem recorded"
        case "retry_scheduled": return "retry scheduled"
        case "attention_required": return "needs attention"
        case "resource_paused": return "paused"
        default: return request ? "a processing state this app has no words for" : clipText(state.replacingOccurrences(of: "_", with: " "), 40)
        }
    }

    static func processor(_ p: String, request: Bool = false) -> String {
        switch p {
        case "running": return "Running"
        case "stopped": return "Stopped"
        case "unobserved": return "Not observed by the server"
        default: return request ? "In a state this app has no words for" : clipText(p.capitalized, 40)
        }
    }

    static func availability(_ state: String, request: Bool = false) -> String {
        request ? "limited by the server for now" : clipText(state.replacingOccurrences(of: "_", with: " "), 40)
    }

    static func role(_ view: String?) -> String {
        view == "owner" ? "Owner" : view == "external" ? "Member" : "Role not known"
    }
}

func clipText(_ s: String, _ n: Int) -> String { s.count > n ? String(s.prefix(n - 1)) + "…" : s }
