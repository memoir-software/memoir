// Memoir Menu: a menu-bar icon with a very short menu, and a desktop window
// that holds everything else: status, setup, the local copies and settings.
// A thin AppKit shell: MemoirModel.swift reads Memoir through MemoirClient.swift
// (POST /v1/commands with this app's own account credential) and
// MemoirWindow.swift draws the window. The icon is a scribe's quill while
// Memoir is still writing and stars once everything is written, so activity is
// checked lightly: every 2 minutes, every 15 s while writing, and when the menu
// or the window opens. No inference, no AI reading session.
// Build with ./build.sh (./build.sh --install to install into ~/Applications).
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
    var signedInForTest = false

    func applicationDidFinishLaunching(_ n: Notification) {
        NSApp.applicationIconImage = Icons.appIcon
        // The icon and an open menu follow the model: published changes arrive
        // before they apply, so the update runs on the next turn of the run loop.
        changes = model.objectWillChange.sink { [weak self] _ in
            DispatchQueue.main.async { self?.modelChanged() }
        }
        // Test aid: MEMOIR_MENU_SIGNIN_FILE=<connection.json> signs the test run
        // in through the same path as Settings (probe, contract, Keychain), then
        // continues. Only with a test aid on; pair with a scratch MEMOIR_MENU_STATE
        // and MEMOIR_MENU_KEYCHAIN_SERVICE.
        if testMode, let file = ProcessInfo.processInfo.environment["MEMOIR_MENU_SIGNIN_FILE"], !signedInForTest {
            signedInForTest = true
            Task { @MainActor in
                let entry = FileManager.default.contents(atPath: file).flatMap { Accounts.parseConnectionFile($0).first }
                let label = ProcessInfo.processInfo.environment["MEMOIR_MENU_SIGNIN_LABEL"] ?? "Test"
                let e = entry == nil ? "no connection in \(file)" : await self.model.signIn(name: entry!.name, label: label, endpoint: entry!.endpoint, token: entry!.token)
                print("test sign-in: \(e ?? "ok")")
                self.applicationDidFinishLaunching(n)
            }
            return
        }
        if let dir = snapshotDir {
            Snapshots.run(model: model, menu: self, dir: dir)
            return
        }
        if !dumpMode {
            let i = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
            i.menu = menu
            item = i
        }
        menu.delegate = self
        // Items are enabled by hand, not by AppKit.
        menu.autoenablesItems = false
        installMainMenu()
        model.clearViewerConnections()
        updateIcon()
        model.refreshStatus()
        if dumpMode { dumpMenuWhenReady() }
        else { model.refreshActivity() }
    }

    func modelChanged() {
        updateIcon()
        if menuOpen, let row = statusRow { fillStatusRow(row) }
    }

    // MARK: icon

    // Quill writing while Memoir writes, a still quill while saves wait, stars
    // when all is written, arrows during a local copy, a red warning while a
    // server is unreachable, refuses the credential or its processor stopped.
    // A small "!" beside it for a processing problem, "?" when an account could not be checked.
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
        else if w.active { image = Icons.scribeResting; iconName = "scribe waiting" }
        else { image = Icons.stars; iconName = "stars" }
        guard let button = item?.button else { return }
        button.image = image
        button.title = badge()
        button.imagePosition = .imageLeading
        button.toolTip = model.busy.map { "\($0)…" } ?? "Memoir · \(model.statusLine())"
    }

    func badge() -> String {
        let w = model.writing()
        return w.problem ? "!" : (!w.unchecked.isEmpty && model.memoirLevel() < .alert ? "?" : "")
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
            : model.accounts.isEmpty ? Icons.symbol("person.crop.circle.badge.plus", size: 13)
            : model.lastCheck == nil ? Icons.symbol("ellipsis", size: 13)
            : w.active ? Icons.scribeResting : Icons.stars
        row.toolTip = "\(model.checkedTitle()). Click for details."
    }

    @objc func openStatus() { showWindow(.status) }
    @objc func openWindowFromMenu() { showWindow(nil) }
    @objc func quit() { NSApp.terminate(nil) }

    func applicationWillTerminate(_ n: Notification) { model.stopViewers() }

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
        // Centred the first time; afterwards where it was last left.
        w.center()
        w.setFrameAutosaveName("MemoirWindow")
        return w
    }

    // Superwhisper's look: no title, a transparent title bar over a full-size
    // content view, and an empty unified toolbar so the traffic lights sit
    // lower, in the sidebar.
    static func configuredWindow(offscreen: Bool = false) -> NSWindow {
        let w = (offscreen ? OffscreenWindow.self : NSWindow.self).init(contentRect: NSRect(x: 0, y: 0, width: 750, height: 500),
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
    // Minimize, and ⌘1 to ⌘7 for the pages, ⌘R to check now.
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

    @objc func checkNow() {
        model.refreshActivity()
        model.refreshStatus()
    }

    // MARK: test aid

    // MEMOIR_MENU_DUMP=1 prints the menu as text once the checks have run, then
    // quits. Pair with MEMOIR_MENU_STATE and MEMOIR_MENU_KEYCHAIN_SERVICE pointing
    // at scratch sign-in records, so no real install is involved.
    func dumpMenuWhenReady() {
        model.refreshActivity()
        Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { timer in
            guard self.dataReady() else { return }
            timer.invalidate()
            print(self.menuText())
            print(self.requestsText())
            fflush(stdout)
            NSApp.terminate(nil)
        }
    }

    func dataReady() -> Bool {
        let m = model
        return !m.checking && (m.lastCheck != nil || m.accounts.isEmpty) && m.statusLoaded
    }

    // Each AI request the window shows, and a check that its Copy button puts
    // exactly that text on the pasteboard (the previous pasteboard text is put back).
    func requestsText() -> String {
        let pb = NSPasteboard.general
        let before = pb.string(forType: .string)
        var lines: [String] = []
        for (place, text) in model.aiRequests() {
            model.copy(text)
            let ok = pb.string(forType: .string) == text
            lines.append("== AI request (\(place)), copy \(ok ? "matches" : "DIFFERS"):\n\(text)")
        }
        if let before { model.copy(before) } else { pb.clearContents() }
        return lines.isEmpty ? "(no AI request shown)" : lines.joined(separator: "\n")
    }

    // The menu as text, with the icon it would show.
    func menuText() -> String {
        menuNeedsUpdate(menu)
        var lines = ["icon: \(iconName) '\(badge())'", "status level: \(model.level())"]
        for i in menu.items {
            if i.isSeparatorItem { lines.append("----"); continue }
            lines.append("\(i.isEnabled ? "" : "(off) ")\(i.attributedTitle?.string ?? i.title)\(i.keyEquivalent.isEmpty ? "" : "  ⌘\(i.keyEquivalent.uppercased())")\(i.action != nil ? "  [action]" : "")")
        }
        return lines.joined(separator: "\n")
    }
}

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
