// Orb, Atlas and the Obsidian export: the installed ones. The Mac installation
// (tools/install-mac.py) puts "Memoir Orb.app" and "Memoir Atlas.app" in
// ~/Applications and a launcher for one Obsidian refresh in its own folder
// (~/.memoir-mac/current/obsidian by default). This app only opens the two apps and runs
// that launcher; each of them has its own settings and reaches Memoir through
// the clients' common code. Nothing is bundled, written or served from here.
import AppKit
import Foundation

enum Viewer: String, CaseIterable, Identifiable {
    case orb, atlas
    var id: String { rawValue }
    var title: String { self == .orb ? "Orb" : "Atlas" }
    var appName: String { "Memoir \(title)" }
    var text: String {
        self == .orb ? "Your memoir drawn as light, in the browser."
            : "A read-only explorer of your memoir, served on this Mac and opened in the browser."
    }
    // Where the Mac installation puts it.
    var appPath: String { "\(Config.home)/Applications/\(appName).app" }
    var buildCommand: String { "node clients/build.mjs \(rawValue) DIR" }
}

extension MemoirModel {
    func viewerInstalled(_ v: Viewer) -> Bool {
        var directory: ObjCBool = false
        return FileManager.default.fileExists(atPath: v.appPath, isDirectory: &directory) && directory.boolValue
    }

    func openViewer(_ v: Viewer) {
        guard !testMode, viewerInstalled(v) else { return }
        NSWorkspace.shared.openApplication(at: URL(fileURLWithPath: v.appPath), configuration: NSWorkspace.OpenConfiguration()) { _, error in
            guard let error else { return }
            DispatchQueue.main.async { self.alert(v.appName, "\(v.appName) could not be opened: \(error.localizedDescription)") }
        }
    }

    // The Mac installation's launcher for one refresh of the Obsidian vault.
    var obsidianLauncher: String { Config.obsidianLauncher }

    var obsidianInstalled: Bool {
        var directory: ObjCBool = false
        return FileManager.default.fileExists(atPath: obsidianLauncher, isDirectory: &directory) && !directory.boolValue
            && FileManager.default.isExecutableFile(atPath: obsidianLauncher)
    }

    // Runs the launcher once, without arguments and with the minimal
    // environment, and keeps its last output line and whether it succeeded.
    func refreshObsidian(then: (() -> Void)? = nil) {
        guard busy == nil, obsidianInstalled else { return }
        #if TESTAIDS
        if testMode && TestAids.home == nil { return }   // an aid never runs the installed launcher
        #endif
        busy = "Refreshing the Obsidian copy"
        let launcher = obsidianLauncher
        DispatchQueue.global(qos: .utility).async {
            let r = Child.run(launcher, [], seconds: 600, limit: 1024 * 1024, keepTail: true)
            let ok = r.failure == nil && r.exit == 0
            var line: String
            switch r.failure {
            case "start": line = "The launcher could not be started: \(r.startError)"
            case "timeout": line = "The refresh did not finish within 10 minutes, so it was stopped."
            default: line = r.lastLine(r.out) ?? r.lastLine(r.err) ?? (ok ? "Finished without a message." : "Stopped without a message (\(r.exit.map { "exit \($0)" } ?? "by a signal")).")
            }
            line = clipText(line, 300)
            DispatchQueue.main.async {
                self.busy = nil
                self.obsidianResult = ObsidianResult(ok: ok, line: line, at: Date())
                self.lastMessage = ok ? nil : "The Obsidian refresh did not succeed: \(line)"
                then?()
            }
        }
    }
}
