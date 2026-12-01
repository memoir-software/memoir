// Test aid: MEMOIR_APP_SNAPSHOTS=<folder> renders every page of the window
// offscreen, in light and dark, at window size (750 x 500 pt, 2x), from real
// read-only server checks, plus the short menu as text, then quits. No status
// item is created. Run it with a test bundle ID, MEMOIR_MENU_STATE and
// MEMOIR_MENU_KEYCHAIN_SERVICE pointing at scratch sign-in records (see README).
import AppKit
import SwiftUI

enum Snapshots {
    static func run(model: MemoirModel, menu: App, dir: String) {
        try? FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
        model.refreshStatus()
        model.refreshActivity()
        let started = Date()
        Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { timer in
            // A slow server: after 60 s, render with what is there.
            guard menu.dataReady() || Date().timeIntervalSince(started) > 60 else { return }
            timer.invalidate()
            render(model: model, dir: dir)
            let text = menu.menuText() + "\n" + menu.requestsText()
            try? (text + "\n").write(toFile: dir + "/menu.txt", atomically: true, encoding: .utf8)
            print(text)
            print("Snapshots in \(dir)")
            fflush(stdout)
            NSApp.terminate(nil)
        }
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
                try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: file))
                window.orderOut(nil)
                window.close()
            }
        }
    }
}

extension Snapshots {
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
