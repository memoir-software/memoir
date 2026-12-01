// Test aid, only in a build made with ./build.sh --test-aids:
// MEMOIR_APP_SNAPSHOTS=<folder> renders every page of the window offscreen, in
// light and dark, at window size (750 x 500 pt, 2x) and once at the page's
// full height, from one real read-only status check, plus the menu and the
// pages' wording as text (menu.txt), then quits. No status item is created.
// The folder is made private (mode 700) and every file in it is written with
// mode 600: the pictures show addresses, memoir names and save titles.
#if TESTAIDS
import AppKit
import SwiftUI

enum Snapshots {
    static func run(model: MemoirModel, menu: App, dir: String) {
        guard prepare(dir) else {
            print("\(dir) could not be made a private folder (mode 700) of this user; nothing was written.")
            exit(2)
        }
        model.refreshActivity()
        let started = Date()
        Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { timer in
            // The status check gives up after 90 s; a little longer and the pages are drawn as they are.
            guard menu.dataReady() || Date().timeIntervalSince(started) > 100 else { return }
            timer.invalidate()
            let finish = {
                render(model: model, dir: dir)
                let text = menu.menuText() + "\n" + menu.pagesText() + "\n" + menu.requestsText()
                write(Data((text + "\n").utf8), dir + "/menu.txt")
                print(text)
                print("Snapshots in \(dir)")
                fflush(stdout)
                NSApp.terminate(nil)
            }
            // With MEMOIR_MENU_DUMP=obsidian as well, the launcher found under
            // MEMOIR_MENU_HOME (never the installed one) runs first, so the
            // Memoirs page is drawn with its result.
            if TestAids.dump == "obsidian", TestAids.home != nil, model.obsidianInstalled { model.refreshObsidian { finish() } }
            else { finish() }
        }
    }

    // The folder exists, is this user's and is private; false when it cannot be made so.
    static func prepare(_ dir: String) -> Bool {
        let files = FileManager.default
        do {
            try files.createDirectory(atPath: dir, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
            try files.setAttributes([.posixPermissions: 0o700], ofItemAtPath: dir)
            return true
        } catch { return false }
    }

    static func write(_ data: Data, _ file: String) {
        try? FileManager.default.removeItem(atPath: file)
        FileManager.default.createFile(atPath: file, contents: data, attributes: [.posixPermissions: 0o600])
    }

    static func render(model: MemoirModel, dir: String) {
        for page in Page.allCases {
            // Light and dark at window size, then light at the page's full height.
            for (dark, full) in [(false, false), (true, false), (false, true)] {
                let nav = Navigation()
                nav.page = page
                let window = App.configuredWindow(offscreen: true)
                window.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
                let root = RootView(model: model, nav: nav).environment(\.colorScheme, dark ? .dark : .light)
                    .environment(\.flatPages, true)
                let hosting = NSHostingView(rootView: root)
                hosting.sizingOptions = []
                window.contentView = hosting
                // Far off screen: never seen, but drawn with its title bar and buttons.
                window.setFrame(NSRect(x: -20000, y: -20000, width: 750, height: 500), display: false)
                window.orderFrontRegardless()
                RunLoop.current.run(until: Date().addingTimeInterval(0.2))
                // The toolbar settles once shown and grows the window: pin it back.
                window.setFrame(NSRect(x: -20000, y: -20000, width: 750, height: full ? fullHeight(model, page) : 500), display: true)
                RunLoop.current.run(until: Date().addingTimeInterval(0.4))
                guard let frame = window.contentView?.superview ?? window.contentView,
                      let rep = frame.bitmapImageRepForCachingDisplay(in: frame.bounds) else { continue }
                frame.cacheDisplay(in: frame.bounds, to: rep)
                let file = "\(dir)/\(Page.allCases.firstIndex(of: page)! + 1)-\(page.rawValue)-\(dark ? "dark" : full ? "light-full" : "light").png"
                if let png = rep.representation(using: .png, properties: [:]) { write(png, file) }
                window.orderOut(nil)
                window.close()
            }
        }
    }

    // Header (56 pt) + the page's cards at the content column's width + footer (40 pt).
    static func fullHeight(_ model: MemoirModel, _ page: Page) -> CGFloat {
        let nav = Navigation()
        nav.page = page
        let body = NSHostingView(rootView: PageBody(model: model, nav: nav).frame(width: 750 - 186).environment(\.colorScheme, .light))
        return max(500, 56 + body.fittingSize.height + 40)
    }
}

// A window macOS never pulls back on screen, for offscreen rendering.
final class OffscreenWindow: NSWindow {
    override func constrainFrameRect(_ frameRect: NSRect, to screen: NSScreen?) -> NSRect { frameRect }
}
#endif
