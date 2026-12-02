// Memoir Menu: a menu-bar icon with a very short menu, and a desktop window
// that holds everything else: status, setup, the viewers, the memoirs and
// settings. A thin AppKit shell: MemoirModel.swift holds what the status
// report said (MemoirStatus.swift runs status.mjs, the app's only connection
// to Memoir) and MemoirWindow.swift draws the window. The icon is a scribe's
// quill while Memoir is still writing and stars once everything is written,
// so activity is checked lightly: every 2 minutes, every 15 s while writing,
// and when the menu or the window opens. No inference, no AI reading session.
// Build with ./build.sh.
import AppKit
import Combine
import SwiftUI

final class App: NSObject, NSApplicationDelegate, NSMenuDelegate, NSWindowDelegate {
    let model = MemoirModel()
    let nav = Navigation()
    var item: NSStatusItem? = nil
    let menu = NSMenu()
    var statusRow: NSMenuItem? = nil
    var menuOpen = false
    var scribeTimer: Timer? = nil
    var scribeFrame = 0
    var iconName = "stars"
    var window: NSWindow? = nil
    var changes: AnyCancellable? = nil

    func applicationDidFinishLaunching(_ n: Notification) {
        NSApp.applicationIconImage = Icons.appIcon
        // The icon and an open menu follow the model: published changes arrive
        // before they apply, so the update runs on the next turn of the run loop.
        changes = model.objectWillChange.sink { [weak self] _ in
            DispatchQueue.main.async { self?.modelChanged() }
        }
        #if TESTAIDS
        if testMode {
            // An aid never reads the installed client's settings: it is told which file to use.
            guard !Config.usesInstalledSettings else {
                print("The test aids need MEMOIR_MENU_SETTINGS=<settings file> (or a test build made with --settings).")
                exit(2)
            }
            if let dir = TestAids.snapshots {
                Snapshots.run(model: model, menu: self, dir: dir)
                return
            }
        }
        #endif
        if !testMode {
            let i = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
            i.menu = menu
            item = i
        }
        menu.delegate = self
        // Items are enabled by hand, not by AppKit.
        menu.autoenablesItems = false
        installMainMenu()
        updateIcon()
        #if TESTAIDS
        if testMode {
            dumpMenuWhenReady()
            return
        }
        #endif
        model.refreshActivity()
    }

    func modelChanged() {
        updateIcon()
        if menuOpen, let row = statusRow { fillStatusRow(row) }
    }

    // MARK: icon

    // Quill writing while Memoir writes, a still quill while saves wait, stars
    // when nothing waits, arrows during the Obsidian refresh, a red warning
    // while a server is unreachable, an account is not accepted or a processor
    // stopped with saves waiting. A small "!" beside it for a processing
    // problem, "?" when an account could not be checked.
    func updateIcon() {
        let w = model.writing()
        let animate = model.busy == nil && w.active && w.moving && item != nil
        if animate, scribeTimer == nil {
            let t = Timer(timeInterval: 0.11, repeats: true) { [weak self] _ in
                guard let self else { return }
                self.scribeFrame = (self.scribeFrame + 1) % Icons.scribeFrames.count
                self.item?.button?.image = Icons.scribeFrames[self.scribeFrame]
            }
            t.tolerance = 0.02
            // Common modes keep the quill writing while the menu is open.
            RunLoop.main.add(t, forMode: .common)
            scribeTimer = t
        } else if !animate {
            scribeTimer?.invalidate()
            scribeTimer = nil
        }
        let image: NSImage
        if model.busy != nil { image = Icons.syncing; iconName = "syncing" }
        else if model.memoirLevel() == .alert { image = Icons.processorDown; iconName = "processor stopped" }
        else if animate { image = Icons.scribeFrames[scribeFrame]; iconName = "scribe writing" }
        else if w.active { image = Icons.scribeResting; iconName = w.moving ? "scribe writing" : "scribe waiting" }
        else { image = Icons.stars; iconName = "stars" }
        guard let button = item?.button else { return }
        button.image = image
        button.title = badge()
        button.imagePosition = .imageLeading
        button.toolTip = model.busy.map { "\($0)…" } ?? "Memoir · \(model.statusLine())"
    }

    func badge() -> String {
        let w = model.writing()
        if w.problem { return "!" }
        return model.phase == .failed || (!w.unchecked.isEmpty && model.memoirLevel() < .alert) ? "?" : ""
    }

    // MARK: menu: status line, Open Memoir…, Quit

    func menuWillOpen(_ menu: NSMenu) {
        menuOpen = true
        model.refreshIfStale()
    }

    func menuDidClose(_ menu: NSMenu) { menuOpen = false }

    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        // Is everything ok, is there something to do: coloured when not. A click
        // opens the window on the Status page, where the details are.
        let status = NSMenuItem(title: "", action: #selector(openStatus), keyEquivalent: "")
        status.target = self
        fillStatusRow(status)
        statusRow = status
        menu.addItem(status)
        menu.addItem(.separator())
        let open = NSMenuItem(title: "Open Memoir…", action: #selector(openWindowFromMenu), keyEquivalent: "")
        open.target = self
        menu.addItem(open)
        menu.addItem(.separator())
        let quit = NSMenuItem(title: "Quit", action: #selector(quit), keyEquivalent: "q")
        quit.target = self
        menu.addItem(quit)
    }

    // Filled in place, so an open menu can follow a check.
    func fillStatusRow(_ row: NSMenuItem) {
        let w = model.writing()
        let lv = model.level()
        let line = model.statusLine()
        row.title = line
        let color: NSColor = [.alert: NSColor.systemRed, .warn: NSColor.systemOrange, .info: NSColor.secondaryLabelColor][lv] ?? .labelColor
        row.attributedTitle = NSAttributedString(string: line, attributes: [
            .font: NSFont.systemFont(ofSize: 13, weight: lv == .alert || lv == .warn ? .semibold : .regular),
            .foregroundColor: color])
        row.image = lv >= .warn ? Icons.warning(size: 13)
            : model.phase == .starting ? Icons.symbol("ellipsis", size: 13)
            : model.phase == .notSetUp ? Icons.symbol("person.crop.circle.badge.plus", size: 13)
            : w.active ? Icons.scribeResting : Icons.stars
        row.toolTip = "\(model.checkedTitle()). Click for details."
    }

    @objc func openStatus() { showWindow(.status) }
    @objc func openWindowFromMenu() { showWindow(nil) }
    @objc func quit() { NSApp.terminate(nil) }

    // MARK: window

    // Opens or focuses the window; nil keeps the page it had when last closed.
    func showWindow(_ page: Page?) {
        if let page { nav.page = page }
        let w = window ?? makeWindow()
        window = w
        NSApp.setActivationPolicy(.regular)
        model.refreshIfStale()
        w.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func makeWindow() -> NSWindow {
        let w = App.configuredWindow()
        let hosting = NSHostingView(rootView: RootView(model: model, nav: nav))
        // The window sets its own size and minimum (configuredWindow), not the pages.
        hosting.sizingOptions = []
        w.contentView = hosting
        w.setContentSize(NSSize(width: 750, height: 500))
        w.delegate = self
        w.isReleasedWhenClosed = false
        // Centred the first time; afterwards where it was last left (the one
        // thing this app writes: its own preference).
        w.center()
        w.setFrameAutosaveName("MemoirWindow")
        return w
    }

    // Superwhisper's look: no title, a transparent title bar over a full-size
    // content view, and an empty unified toolbar so the traffic lights sit
    // lower, in the sidebar.
    static func configuredWindow(offscreen: Bool = false) -> NSWindow {
        #if TESTAIDS
        let kind: NSWindow.Type = offscreen ? OffscreenWindow.self : NSWindow.self
        #else
        let kind: NSWindow.Type = NSWindow.self
        #endif
        let w = kind.init(contentRect: NSRect(x: 0, y: 0, width: 750, height: 500),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                          backing: .buffered, defer: false)
        w.title = "Memoir"
        w.titleVisibility = .hidden
        w.titlebarAppearsTransparent = true
        w.isMovableByWindowBackground = true
        let bar = NSToolbar(identifier: "MemoirWindowToolbar")
        bar.showsBaselineSeparator = false
        w.toolbar = bar
        w.toolbarStyle = .unified
        w.titlebarSeparatorStyle = .none
        w.minSize = NSSize(width: 700, height: 460)
        w.setFrame(NSRect(x: 0, y: 0, width: 750, height: 500), display: false)
        return w
    }

    // Back to a menu-bar-only app (no Dock icon) once the window is closed.
    func windowWillClose(_ notification: Notification) {
        DispatchQueue.main.async { NSApp.setActivationPolicy(.accessory) }
    }

    // Clicking the Dock icon while the window is closed reopens it.
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag { showWindow(nil) }
        return true
    }

    // The app keeps running in the menu bar when its window closes.
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

    // The main menu shown while the window is open: Quit, Close (⌘W), Copy,
    // Minimize, and ⌘1 to ⌘6 for the six pages, ⌘R to check now.
    func installMainMenu() {
        let main = NSMenu()
        func sub(_ title: String, _ items: [NSMenuItem]) {
            let holder = NSMenuItem(title: title, action: nil, keyEquivalent: "")
            let m = NSMenu(title: title)
            items.forEach { m.addItem($0) }
            holder.submenu = m
            main.addItem(holder)
        }
        func item(_ title: String, _ sel: Selector?, _ key: String, target: AnyObject? = nil) -> NSMenuItem {
            let i = NSMenuItem(title: title, action: sel, keyEquivalent: key)
            i.target = target
            return i
        }
        sub("Memoir Menu", [
            item("Hide Memoir Menu", #selector(NSApplication.hide(_:)), "h"),
            .separator(),
            item("Quit Memoir Menu", #selector(quit), "q", target: self),
        ])
        sub("File", [item("Close Window", #selector(NSWindow.performClose(_:)), "w")])
        sub("Edit", [
            item("Copy", #selector(NSText.copy(_:)), "c"),
            item("Select All", #selector(NSText.selectAll(_:)), "a"),
        ])
        var go: [NSMenuItem] = Page.allCases.enumerated().map { n, p in
            let i = item(p.title, #selector(goTo(_:)), "\(n + 1)", target: self)
            i.tag = n
            return i
        }
        go.append(.separator())
        go.append(item("Check Now", #selector(checkNow), "r", target: self))
        sub("Go", go)
        let windowMenu = [item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m")]
        sub("Window", windowMenu)
        NSApp.mainMenu = main
        NSApp.windowsMenu = main.items.last?.submenu
    }

    @objc func goTo(_ sender: NSMenuItem) {
        guard sender.tag < Page.allCases.count else { return }
        nav.page = Page.allCases[sender.tag]
    }

    @objc func checkNow() { model.refreshActivity() }
}

// MARK: test aids (only in a build made with ./build.sh --test-aids)

#if TESTAIDS
extension App {
    // MEMOIR_MENU_DUMP=1 prints the menu, the pages' wording and the AI
    // requests as text once the check has run, then quits. No status item, no
    // window. MEMOIR_MENU_DUMP=obsidian also runs the Obsidian launcher found
    // under MEMOIR_MENU_HOME (never the installed one) and prints its result.
    func dumpMenuWhenReady() {
        model.refreshActivity()
        Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { timer in
            guard self.dataReady() else { return }
            timer.invalidate()
            print(self.menuText())
            print(self.pagesText())
            print(self.requestsText())
            let finish = {
                fflush(stdout)
                NSApp.terminate(nil)
            }
            guard TestAids.dump == "obsidian", TestAids.home != nil, self.model.obsidianInstalled else { return finish() }
            self.model.refreshObsidian {
                let r = self.model.obsidianResult
                print("== Obsidian refresh \(r?.ok == true ? "succeeded" : "did not succeed"): \(r?.line ?? "")")
                finish()
            }
        }
    }

    func dataReady() -> Bool { !model.checking && model.lastCheck != nil }

    // Each AI request the window shows, and a check that its Copy button
    // delivers exactly that text. In an aid run Copy keeps the text in memory
    // (MemoirModel.copy): the pasteboard is never touched.
    func requestsText() -> String {
        var lines: [String] = []
        for (place, text) in model.aiRequests() {
            model.copied = nil
            model.copy(text)
            lines.append("== AI request (\(place)), copy \(model.copied == text ? "matches" : "DIFFERS"):\n\(text)")
        }
        return lines.isEmpty ? "(no AI request shown)" : lines.joined(separator: "\n")
    }

    // The menu as text, with the icon it would show.
    func menuText() -> String {
        updateIcon()
        menuNeedsUpdate(menu)
        var lines = ["icon: \(iconName) '\(badge())'", "status level: \(model.level())"]
        for i in menu.items {
            if i.isSeparatorItem { lines.append("----"); continue }
            lines.append("\(i.isEnabled ? "" : "(off) ")\(i.attributedTitle?.string ?? i.title)\(i.keyEquivalent.isEmpty ? "" : "  ⌘\(i.keyEquivalent.uppercased())")\(i.action != nil ? "  [action]" : "")")
        }
        return lines.joined(separator: "\n")
    }

    // What the pages say, as text: the lines, each setup step with what was
    // checked, and what the app found installed.
    func pagesText() -> String {
        let m = model
        var lines = ["== Home: \(m.statusLine())  [\(m.level())]", "== Status: \(m.memoirLine())  [\(m.memoirLevel())]"]
        if let f = m.checkFailure { lines.append("   \(f.sentence)" + (f.detail.map { " (\($0))" } ?? "")) }
        for a in m.accounts { lines.append("   \(a.name): \(m.summary(a))  [\(m.level(a))]") }
        lines.append("== Setup: " + (m.setupProgress().map { "\($0.done) of \($0.total) done" } ?? "checking"))
        for step in SetupStep.allCases {
            let s = m.stageState(step)
            lines.append("   \(step.rawValue + 1). \(step.title): \(s?.done == true ? "done" : "not done") · \(s?.detail ?? "checking")")
            for f in s?.facts ?? [] { lines.append("      - \(f)") }
        }
        lines.append("== Viewers: " + Viewer.allCases.map { "\($0.appName) \(m.viewerInstalled($0) ? "found" : "missing")" }.joined(separator: ", "))
        lines.append("== Memoirs: Obsidian launcher \(m.obsidianInstalled ? "found" : "missing")")
        lines.append("== Settings: settings file \(m.settingsFile); accounts file \(m.accountsFile ?? "not known")")
        for a in m.accounts {
            let c = m.states[a.name]?.contract
            lines.append("   \(a.name) · \(a.endpoint) · \(Words.role(c?.view)) · memoir \(c?.identity ?? "not known")\(a.placementProof ? " · endpoint proved by signature before the credential is sent" : "")")
        }
        return lines.joined(separator: "\n")
    }
}
#endif

@main
enum Main {
    static let delegate = App()

    static func main() {
        let app = NSApplication.shared
        app.delegate = delegate
        app.setActivationPolicy(.accessory)
        app.run()
    }
}
