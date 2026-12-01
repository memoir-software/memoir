// What the menu bar and the desktop window both show and do. Everything about
// Memoir comes from one status report: MemoirStatus.swift runs status.mjs,
// which asks the server through the Memoir clients' common code with the
// accounts the settings file names. Nothing here holds a credential or makes a
// network call, and nothing starts, stops or changes a Memoir service. The app
// writes no file except its own preference (the window's frame).
import AppKit
import Combine
import ServiceManagement

// How the status row is coloured, worst last: fine, nothing to do yet,
// something to look at, something broken.
enum Level: Int, Comparable {
    case ok, info, warn, alert
    static func < (a: Level, b: Level) -> Bool { a.rawValue < b.rawValue }
}

// What the last checks found, across the accounts. Saves and scribe work count
// as writing; they move only while the server's processor runs.
struct Writing {
    var saves = 0, scribes = 0, moving = false, problem = false
    var stopped: [String] = []     // processor reported stopped with work waiting
    var idle: [String] = []        // processor reported stopped, nothing waiting
    var unchecked: [String] = []   // could not be reached or was not accepted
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
    case server, account, aiHost, provider
    var id: Int { rawValue }
    var title: String {
        switch self {
        case .server: return "Memoir server reachable"
        case .account: return "Account selected"
        case .aiHost: return "AI host connected"
        case .provider: return "Processing provider set"
        }
    }
    var help: String {
        switch self {
        case .server: return "The address of your Memoir server's command endpoint answers."
        case .account: return "This app's settings file names an account, and the server accepts that account's credential."
        case .aiHost: return "An AI host (Claude Code, Claude desktop, Codex…) reads this memoir through the Memoir MCP client."
        case .provider: return "The server's processor runs with a provider, so sent saves get written into pages."
        }
    }
}

// Where the app stands: no check finished yet, the status script itself did
// not run, the settings file is missing or refused, or accounts were checked.
enum Phase { case starting, failed, notSetUp, ready }

// The last run of the Mac installation's Obsidian export.
struct ObsidianResult {
    var ok: Bool
    var line: String
    var at: Date
}

final class MemoirModel: ObservableObject {
    @Published var accounts: [Account] = []
    @Published var states: [String: AccountState] = [:]
    @Published var settingsFile = Config.settings   // as the status script resolved it
    @Published var accountsFile: String? = nil      // the shared private accounts file the settings name
    @Published var settingsError: String? = nil     // "settings_missing" or "settings_invalid"
    @Published var checkFailure: CheckFailure? = nil
    @Published var checking = false
    @Published var lastCheck: Date? = nil
    @Published var busy: String? = nil
    @Published var lastMessage: String? = nil
    @Published var obsidianResult: ObsidianResult? = nil
    @Published var loginEnabled = SMAppService.mainApp.status == .enabled
    var nextCheck: Timer? = nil
    #if TESTAIDS
    var copied: String? = nil   // what Copy delivered, kept in memory: the aids never touch the pasteboard
    #endif

    var phase: Phase {
        if lastCheck == nil { return .starting }
        if checkFailure != nil { return .failed }
        if settingsError != nil { return .notSetUp }
        return .ready
    }

    // MARK: checks (one run of the status script)

    func refreshActivity() {
        guard !checking else { return }
        checking = true
        DispatchQueue.global(qos: .utility).async {
            let outcome = StatusScript.run()
            DispatchQueue.main.async {
                switch outcome {
                case .report(let r):
                    self.accounts = r.accounts
                    self.states = r.states
                    self.settingsFile = r.settings
                    self.accountsFile = r.accountsFile
                    self.settingsError = r.error
                    self.checkFailure = nil
                case .failed(let f):
                    // Nothing was checked: an earlier answer is not shown as current.
                    self.states = [:]
                    self.checkFailure = f
                }
                self.lastCheck = Date()
                self.checking = false
                self.scheduleCheck()
            }
        }
    }

    // When the menu or the window opens: anything older than 30 s is checked again.
    func refreshIfStale() {
        if lastCheck.map({ Date().timeIntervalSince($0) > 30 }) ?? true { refreshActivity() }
    }

    // The light background check for the icon: every 2 minutes, every 15 s
    // while Memoir is writing (no inference, no AI session).
    func scheduleCheck() {
        nextCheck?.invalidate()
        guard !testMode else { return }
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
            guard s.monitor != nil else { w.unchecked.append(a.name); continue }
            let saves = s.requests.count, scribes = s.workers.count
            w.saves += saves
            w.scribes += scribes
            if saves + scribes > 0 && s.processor != "stopped" { w.moving = true }
            if s.processor == "stopped" && saves + scribes > 0 { w.stopped.append(a.name) }
            if s.idleStopped { w.idle.append(a.name) }
            if s.healthState != "no_recorded_problem" || s.availability != nil { w.problem = true }
        }
        return w
    }

    func level(_ a: Account) -> Level {
        guard let s = states[a.name] else { return .info }
        if s.reachable == false || s.signInError != nil { return .alert }
        guard s.monitor != nil else { return .warn }
        if s.processor == "stopped" && s.waiting { return .alert }
        if s.healthState != "no_recorded_problem" || s.availability != nil { return .warn }
        // Nothing is waiting, but nothing would be processed either: not "ok".
        if s.processor == "stopped" { return .info }
        return .ok
    }

    func memoirLevel() -> Level {
        switch phase {
        case .starting, .notSetUp: return .info
        case .failed: return .warn
        case .ready: return accounts.map(level).max() ?? .info
        }
    }

    func level() -> Level { max(memoirLevel(), setupComplete() ? .ok : .info) }

    // The one-line answer to "is everything ok, is there something to do?".
    func statusLine(withSetup: Bool = true) -> String {
        var line = memoirLine()
        if withSetup, phase == .ready, let p = setupProgress(), p.done < p.total { line += " · Setup \(p.done) of \(p.total)" }
        return line
    }

    func memoirLine() -> String {
        switch phase {
        case .starting: return "Checking…"
        case .failed: return "Memoir could not be checked · open Status"
        case .notSetUp: return "Not set up yet · open Setup"
        case .ready: break
        }
        let down = accounts.filter { states[$0.name]?.reachable == false }.map(\.name)
        if !down.isEmpty { return "\(down.joined(separator: " and ")) server not reachable" }
        let refused = accounts.compactMap { a in states[a.name]?.signInError.map { "\(a.name): \(Words.short($0))" } }
        if !refused.isEmpty { return refused.joined(separator: " · ") }
        let w = writing()
        if !accounts.isEmpty && w.unchecked.count == accounts.count { return "\(w.unchecked.joined(separator: " and ")): activity could not be read" }
        var parts: [String] = []
        if w.saves > 0 { parts.append(w.saves == 1 ? "1 save" : "\(w.saves) saves") }
        if w.scribes > 0 { parts.append(w.scribes == 1 ? "1 scribe" : "\(w.scribes) scribes") }
        var line: String
        if !w.stopped.isEmpty {
            line = (w.stopped.count == 1 ? "\(w.stopped[0]) processor stopped" : "\(w.stopped.joined(separator: " and ")) processors stopped")
                + " · " + parts.joined(separator: ", ") + " waiting"
        } else if w.active {
            line = "Memoir is " + (w.moving ? "writing" : "waiting") + " · " + parts.joined(separator: ", ")
        } else if !w.idle.isEmpty {
            // The server answers and nothing waits, but a save sent now would wait.
            line = "Nothing waiting · " + (accounts.count == 1 ? "" : w.idle.joined(separator: " and ") + " ") + "processor not running"
        } else {
            line = "Memoir is running · all written"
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

    // An account's activity in a few words ("all written", "2 saves waiting
    // (processor stopped)"), without a final full stop. With `request: true`
    // nothing the server chose is repeated.
    func summary(_ a: Account, request: Bool = false) -> String {
        guard let s = states[a.name] else { return "Not checked yet" }
        if s.reachable == false { return "Not reachable: \(lowerFirst(Words.reach(s)))" }
        if let e = s.signInError { return bare(Words.sentence(e, request: request)) }
        if let e = s.monitorError { return "Could not read activity: \(bare(lowerFirst(Words.sentence(e, request: request))))" }
        var parts: [String] = []
        let stopped = s.processor == "stopped"
        let doing = stopped ? "waiting (processor stopped)" : "in progress"
        let n = s.requests.count, k = s.workers.count
        if n > 0 { parts.append(n == 1 ? "1 save \(doing)" : "\(n) saves \(doing)") }
        if k > 0 { parts.append(k == 1 ? "1 scribe \(stopped ? "waiting" : "working")" : "\(k) scribes \(stopped ? "waiting" : "working")") }
        if s.healthState != "no_recorded_problem" { parts.append(Words.health(s.healthState, request: request)) }
        if let av = s.availability { parts.append(Words.availability(av, request: request)) }
        if !parts.isEmpty { return parts.joined(separator: " · ") }
        return s.idleStopped ? "The server answers and nothing is waiting, but its processor is not running: a save sent now waits until it runs"
                             : "all written"
    }

    // MARK: setup (4 steps, all seen from the server)

    // A step is done when any selected account shows it. nil until first checked.
    // `facts` say what the app checked and what it found, done or not.
    func stageState(_ step: SetupStep) -> StageState? {
        let when = lastCheck.map { " (checked \(relative($0)))" } ?? ""
        switch phase {
        case .starting:
            return nil
        case .failed:
            return StageState(done: false, detail: "Not checked: the status check did not run",
                              facts: ["Tried to run the status check\(when). \(checkFailure?.sentence ?? "")"])
        case .notSetUp:
            let missing = settingsError == "settings_missing"
            return StageState(done: false,
                              detail: step == .server || step == .account ? (missing ? "This app has no settings file yet" : "This app's settings file cannot be used")
                                                                          : "Waiting for the settings file",
                              facts: ["Looked for the settings file \(tildePath(settingsFile))\(when): "
                                      + (missing ? "it does not exist." : "it exists, but it or the accounts file it names was refused.")])
        case .ready:
            break
        }
        let checked = accounts.compactMap { a in states[a.name].map { (a, $0) } }
        guard !checked.isEmpty else { return nil }
        switch step {
        case .server:
            if let (a, s) = checked.first(where: { $0.1.answersAsMemoir }) {
                var facts = ["Asked \(a.endpoint) without any credential\(when); it answered as a Memoir server."]
                if s.reach == "memoir_unavailable" { facts.append("It also said the memoir is not available right now.") }
                if let v = version(s) { facts.append("Server version: \(clip(v, 40)).") }
                facts += checked.filter { $0.0.name != a.name }.map { "\($0.0.name), asked the same way: \(lowerFirst(Words.reach($0.1)))." }
                return StageState(done: true, detail: "Your Memoir server at \(a.host) answers", facts: facts)
            }
            return StageState(done: false, detail: checked.first.map { "\($0.0.name): \(lowerFirst(Words.reach($0.1)))" } ?? "Not reachable",
                              facts: checked.map { "Asked \($0.0.endpoint) without any credential\(when): \(lowerFirst(Words.reach($0.1)))." })
        case .account:
            let lives = "The credential lives in the private accounts file shared by the Memoir clients on this Mac"
                + (accountsFile.map { " (\(tildePath($0)))" } ?? "") + ", never in this app."
            if let (a, s) = checked.first(where: { $0.1.contract != nil }) {
                let owner = s.contract?.view == "owner"
                var facts = ["The settings file \(tildePath(settingsFile)) names the account \(a.name). The server accepted its credential\(when) and answered for the memoir \(s.memoirName.map { "\"\(clip($0, 80))\"" } ?? "it belongs to")."]
                facts.append(owner ? "The account is the owner: this app sees every account's saves and sessions."
                                   : "The account is a member: this app sees only this account's own saves and sessions.")
                if a.placementProof { facts.append("The endpoint proved its identity by signature before the credential was sent.") }
                facts.append(lives)
                return StageState(done: true, detail: "\(a.name) accepted \(owner ? "as owner" : "as a member")", facts: facts)
            }
            let facts: [String] = checked.map { a, s in
                if let e = s.signInError { return "Asked \(a.endpoint) for its contract as the account \(a.name)\(when). \(Words.sentence(e))" }
                return "Did not try the account \(a.name)\(when): \(lowerFirst(Words.reach(s)))."
            }
            return StageState(done: false, detail: checked.compactMap { $0.1.signInError }.first.map { Words.sentence($0) } ?? "Not tried: the server is not reachable",
                              facts: facts + [lives])
        case .aiHost:
            if let (a, s) = checked.first(where: { ($0.1.aiSessions ?? 0) > 0 }) {
                let last = s.lastAISession.map { "started \(relativeDate($0))" } ?? "recorded"
                return StageState(done: true, detail: "An AI host reads \(a.name)",
                                  facts: ["The server's reading history for \(a.name)\(when) shows AI sessions; the last one \(last).",
                                          "That AI host reads this memoir through the Memoir MCP client and can send saves to it."])
            }
            if let (a, s) = checked.first(where: { !$0.1.requests.isEmpty }) {
                return StageState(done: true, detail: "Saves arriving in \(a.name)",
                                  facts: ["\(s.requests.count) save\(s.requests.count == 1 ? "" : "s") from an AI host \(s.requests.count == 1 ? "is" : "are") on the server\(when), so an AI host is connected."])
            }
            let facts: [String] = checked.map { a, s in
                if s.contract == nil { return "\(a.name): not asked\(when), because the account is not accepted yet." }
                if s.aiSessions == nil { return "\(a.name): the server's reading history could not be read\(when)." }
                return "\(a.name): looked at the server's reading history\(when): no AI session yet, and no save is waiting."
            }
            return StageState(done: false, detail: "No AI session seen for this account yet. Add the Memoir MCP client to your AI host and start a session.", facts: facts)
        case .provider:
            let does = "The processor gives each save to a scribe, an AI worker that writes it into pages, using the processing provider set on the server."
            if let (a, s) = checked.first(where: { $0.1.processor == "running" }) {
                return StageState(done: true, detail: "\(a.name): processor running",
                                  facts: ["The server reports its processor running, with \(Words.health(s.healthState))\(when).", does])
            }
            if let (a, s) = checked.first(where: { ($0.1.completedSaves ?? 0) > 0 }) {
                return StageState(done: true, detail: "\(a.name): \(s.completedSaves!) saves written recently",
                                  facts: ["The server lists \(s.completedSaves!) recently written saves for \(a.name)\(when), so a provider has done the writing.",
                                          "The processor itself is \(Words.processor(s.processor).lowercased()) right now."])
            }
            if let (a, s) = checked.first(where: { $0.1.processor == "stopped" }) {
                let n = s.requests.count
                return StageState(done: false, detail: "\(a.name): processor stopped" + (n == 0 ? "" : ", saves waiting"),
                                  facts: ["Asked the server's monitor for \(a.name)\(when): its processor is stopped, "
                                          + (n == 0 ? "and no save is waiting." : "with \(n) save\(n == 1 ? "" : "s") waiting."),
                                          "Asked the server for recently written saves: " + (s.completedSaves == nil ? "no answer." : "it lists none."),
                                          does + " Until the processor runs, a save sent now waits."])
            }
            let facts: [String] = checked.map { a, s in
                if s.contract == nil { return "\(a.name): not asked\(when), because the account is not accepted yet." }
                if s.monitor == nil { return "\(a.name): the server's monitor could not be read\(when)." + (s.monitorError.map { " " + Words.sentence($0) } ?? "") }
                return "\(a.name): asked the server's monitor\(when): it does not report whether its processor runs, and it lists no recently written save."
            }
            return StageState(done: false, detail: "No written save seen yet. Choose a processing provider on the server, then send a first save.", facts: facts + [does])
        }
    }

    // The contract's version can be null (a build from a commit); the monitor then names the commit.
    func version(_ s: AccountState) -> String? { s.contract?.version ?? (s.monitor?["version"] as? String) }

    // MARK: requests for the AI assistant
    // The app never repairs or changes Memoir itself. Where a person needs help,
    // it writes out a request they can read, copy and paste into their AI
    // assistant. A request holds the account name, the address, local paths and
    // the app's own sentences: never text a server chose.

    let askFirst = "Do not restart, repair or change anything without asking me first."
    let aboutApp = "My Memoir Menu app (a Mac app that shows the state of my Memoir server)"

    // Status needs a look: what the app saw, account by account.
    func troubleRequest() -> String {
        if phase == .failed {
            return "\(aboutApp) could not run its status check. \(checkFailure?.sentence ?? "") It runs Node at \(Config.node) with the status script built into the app. Please help me find out why. " + askFirst
        }
        var lines = ["\(aboutApp) says: \(memoirLine())."]
        for a in accounts {
            guard let s = states[a.name] else { continue }
            var l = "- \(a.name) (\(a.endpoint)): \(summary(a, request: true))"
            if s.monitor != nil {
                l += "; processor \(Words.processor(s.processor, request: true).lowercased()), \(Words.health(s.healthState, request: true))"
            }
            lines.append(l)
        }
        lines.append("Please use your Memoir connection (for example the monitor command) to find out why, explain it to me in plain words, and tell me what to do. " + askFirst)
        return lines.joined(separator: "\n")
    }

    // The settings file is missing or refused: what to ask for.
    func notSetUpRequest() -> String? {
        guard phase == .notSetUp else { return nil }
        let found = settingsError == "settings_missing" ? "That file does not exist yet." : "That file exists, but it or the accounts file it names was refused."
        return "\(aboutApp) shows the accounts named in its settings file, \(settingsFile). \(found) It must be a private file (mode 600) containing {\"accountsFile\":\"accounts.json\",\"accounts\":[\"name\"]}, beside the private accounts file every Memoir client on this Mac shares (docs/independent-clients.md in the Memoir repository). The Mac installer (tools/install-mac.py) creates it. Please help me set it up: ask me which account it should show, never display a credential, and ask me before changing anything."
    }

    // A setup step that is not done yet: what to ask for, or nil when there is nothing to ask.
    // It speaks about the first account the step concerns: one that does not
    // answer, one that is not accepted, or (for the last two steps) one that is.
    func setupRequest(_ step: SetupStep) -> String? {
        guard phase == .ready, stageState(step)?.done == false else { return nil }
        let checked = accounts.compactMap { a in states[a.name].map { (a, $0) } }
        switch step {
        case .server:
            guard let (a, s) = checked.first(where: { !$0.1.answersAsMemoir }) else { return nil }
            return "My Memoir Menu app cannot reach my Memoir server at \(a.endpoint) (\(lowerFirst(Words.reach(s)))). Please help me find out whether the server is running and reachable from this Mac. " + askFirst
        case .account:
            guard let (a, s) = checked.first(where: { $0.1.signInError != nil }), let e = s.signInError else { return nil }
            return "My Memoir Menu app's account \"\(a.name)\" at \(a.endpoint) is not accepted. \(Words.sentence(e, request: true)) Its credential is in the private accounts file the Memoir clients on this Mac share"
                + (accountsFile.map { " (\($0))" } ?? "") + ". Please help me find out what is wrong with that account. Never display the credential, and ask me before changing anything."
        case .aiHost:
            guard let (a, _) = checked.first(where: { $0.1.contract != nil }) else { return nil }
            return "Please help me connect you to my Memoir server at \(a.endpoint) through the Memoir MCP client, so you can read my memoir and send saves. Explain each step, and ask me before changing any configuration."
        case .provider:
            guard let (a, s) = checked.first(where: { $0.1.contract != nil }) else { return nil }
            let processor = s.monitor == nil ? "its state could not be read" : Words.processor(s.processor, request: true).lowercased()
            return "My Memoir server at \(a.endpoint) has not written any save into pages yet (processor: \(processor)). Please help me check that a processing provider is set on the server and that its processor runs. " + askFirst
        }
    }

    // There is much more to do with Memoir than this app shows: the way in.
    let onboardingRequest = "Please go through Memoir's onboarding with me."

    // Every request the window shows right now, with where it appears (test aids).
    func aiRequests() -> [(String, String)] {
        var r: [(String, String)] = []
        if let t = notSetUpRequest() { r.append(("Not set up", t)) }
        if memoirLevel() >= .warn { r.append(("Status", troubleRequest())) }
        for step in SetupStep.allCases { if let t = setupRequest(step) { r.append(("Setup \(step.rawValue + 1)", t)) } }
        r.append(("Home and Setup, onboarding", onboardingRequest))
        return r
    }

    func setupProgress() -> (done: Int, total: Int)? {
        let states = SetupStep.allCases.map { stageState($0) }
        guard !states.contains(where: { $0 == nil }) else { return nil }
        return (states.filter { $0!.done }.count, SetupStep.allCases.count)
    }

    func setupComplete() -> Bool { setupProgress().map { $0.done == $0.total } ?? true }

    // MARK: small actions

    func reveal(_ path: String) {
        if FileManager.default.fileExists(atPath: path) { NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: path)]) }
        else { NSWorkspace.shared.open(URL(fileURLWithPath: (path as NSString).deletingLastPathComponent)) }
    }

    func copy(_ text: String) {
        #if TESTAIDS
        if testMode { copied = text; return }
        #endif
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
    }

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
}

// MARK: formatting

func clip(_ s: String, _ n: Int) -> String { clipText(s, n) }

func lowerFirst(_ s: String) -> String { s.prefix(1).lowercased() + s.dropFirst() }
func upperFirst(_ s: String) -> String { s.prefix(1).uppercased() + s.dropFirst() }

// Without its final full stop, to continue a sentence.
func bare(_ s: String) -> String { s.hasSuffix(".") ? String(s.dropLast()) : s }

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

func tildePath(_ p: String) -> String {
    let home = NSHomeDirectory()
    return p == home || p.hasPrefix(home + "/") ? "~" + p.dropFirst(home.count) : p
}

extension ISO8601DateFormatter {
    static let withFractions: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
}
