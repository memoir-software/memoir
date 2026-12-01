// Orb and Atlas, the viewers from the Memoir repository, opened with this app's
// own sign-in. They ship inside the app: build.sh copies the files they load
// when they run (in the repository's layout, with their two npm packages and
// Atlas's built interface) into Contents/Resources/viewers, and records the
// commit in viewers/SOURCE. They run with Node exactly as their READMEs
// describe (`clients/orb/macos-open.mjs`, `clients/atlas/server.mjs`). Both
// read a private connection file, so the app writes one just before launching
// (0600, in its own folder, built from the Keychain credentials) and deletes it
// as soon as the viewer has loaded it: Orb when its launcher exits, Atlas once
// its local server answers. Only name, endpoint and token go in: the
// repository refuses a pinned identity without a placement. Nothing else on
// the Mac is read.
import AppKit
import Foundation

enum Viewer: String, CaseIterable, Identifiable {
    case orb, atlas
    var id: String { rawValue }
    var title: String { self == .orb ? "Orb" : "Atlas" }
    var text: String {
        self == .orb ? "Your memoir drawn as light, in the browser. Opens a private snapshot and refreshes it for the next visit."
            : "A read-only explorer of your memoir, served on this Mac (127.0.0.1) and opened in the browser."
    }
    var entry: String { self == .orb ? "orb/macos-open.mjs" : "atlas/server.mjs" }
}

let atlasPort = Int(ProcessInfo.processInfo.environment["MEMOIR_MENU_ATLAS_PORT"] ?? "") ?? 43129
var viewerDir: String { menuStateDir + "/viewers" }

// Where the viewers run from: the copy inside the app. MEMOIR_MENU_CODE, a test
// override, points at a checkout of the Memoir repository instead.
let viewerOverride = ProcessInfo.processInfo.environment["MEMOIR_MENU_CODE"]
let viewerRoot = viewerOverride ?? ((Bundle.main.resourcePath ?? "") + "/viewers")

extension MemoirModel {
    // The viewer's folder, or nil when this build has no viewers.
    func viewerFolder(_ v: Viewer) -> String? {
        let p = "\(viewerRoot)/clients/\(v.entry)"
        return FileManager.default.fileExists(atPath: p) ? (p as NSString).deletingLastPathComponent : nil
    }

    // Why a viewer can't open yet, with the one-time command when there is one.
    func viewerProblem(_ v: Viewer) -> (reason: String, command: String?)? {
        if accounts.isEmpty { return ("Sign in first (Settings).", nil) }
        guard let folder = viewerFolder(v) else {
            return viewerOverride == nil
                ? ("This copy of Memoir Menu was built without \(v.title). Build it again with build.sh.", nil)
                : ("\(v.title) is not in \(tildePath(viewerRoot)) (MEMOIR_MENU_CODE).", nil)
        }
        guard FileManager.default.isExecutableFile(atPath: nodePath) else {
            return ("\(v.title) needs Node 24, which was not found at \(nodePath). Install Node 24, then build the app again.", nil)
        }
        // A checkout given as a test override may still need its one-time setup.
        if viewerOverride != nil {
            if !FileManager.default.fileExists(atPath: viewerRoot + "/node_modules") {
                return ("The repository's dependencies are not installed yet.", "cd \(shellQuote(viewerRoot)) && npm ci")
            }
            if v == .atlas && !FileManager.default.fileExists(atPath: folder + "/dist/index.html") {
                return ("Atlas's browser interface is not built yet.", "cd \(shellQuote(folder)) && npm ci && npm run build")
            }
        }
        return nil
    }

    // The repository commit the bundled viewers come from, for the Viewers page.
    var viewerSource: String? {
        guard viewerOverride == nil, let s = try? String(contentsOfFile: viewerRoot + "/SOURCE", encoding: .utf8) else { return nil }
        return s.split(separator: " ").dropFirst().first.map { String($0.prefix(12)) }
    }

    func openViewer(_ v: Viewer) {
        guard busy == nil else { return }
        if let p = viewerProblem(v) {
            return alert(v.title, p.reason + (p.command.map { "\n\nRun once in Terminal:\n\($0)" } ?? ""))
        }
        if v == .atlas, let running = atlasProcess, running.isRunning {
            NSWorkspace.shared.open(URL(string: "http://127.0.0.1:\(atlasPort)")!)
            return
        }
        let file: String
        do { file = try writeViewerConnection() } catch { return alert(v.title, "\(error)") }
        busy = "Opening \(v.title)"
        let folder = viewerFolder(v)!
        let process = Process()
        process.executableURL = URL(fileURLWithPath: nodePath)
        process.currentDirectoryURL = URL(fileURLWithPath: folder)
        let err = Pipe()
        process.standardError = err
        process.standardOutput = FileHandle.nullDevice
        if v == .orb {
            process.arguments = ["macos-open.mjs", "--connection", file, "--directory", viewerDir + "/orb"]
            process.terminationHandler = { p in
                try? FileManager.default.removeItem(atPath: file)
                let e = String(decoding: err.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
                DispatchQueue.main.async {
                    self.busy = nil
                    if p.terminationStatus != 0 { self.alert("Orb", "Orb could not open: \(clip(e.trimmingCharacters(in: .whitespacesAndNewlines), 400))") }
                }
            }
        } else {
            process.arguments = ["server.mjs", "--connection", file, "--port", String(atlasPort)]
            let log = viewerDir + "/atlas.log"
            FileManager.default.createFile(atPath: log, contents: nil, attributes: [.posixPermissions: 0o600])
            process.standardError = FileHandle(forWritingAtPath: log) ?? FileHandle.nullDevice
        }
        do { try process.run() } catch {
            try? FileManager.default.removeItem(atPath: file)
            busy = nil
            return alert(v.title, "Cannot start Node at \(nodePath): \(error.localizedDescription)")
        }
        if v == .atlas {
            atlasProcess = process
            waitForAtlas(process, file: file)
        }
    }

    // Atlas loads its connection when it starts: once it answers, the file goes.
    func waitForAtlas(_ process: Process, file: String, attempt: Int = 0) {
        let url = URL(string: "http://127.0.0.1:\(atlasPort)/api/config")!
        var req = URLRequest(url: url)
        req.timeoutInterval = 2
        URLSession.shared.dataTask(with: req) { data, _, _ in
            let live = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }.map { $0["demo"] as? Bool == false } ?? false
            DispatchQueue.main.async {
                if live || !process.isRunning || attempt >= 60 {
                    try? FileManager.default.removeItem(atPath: file)
                    self.busy = nil
                    if live && process.isRunning {
                        NSWorkspace.shared.open(URL(string: "http://127.0.0.1:\(atlasPort)")!)
                    } else {
                        if process.isRunning { process.terminate() }
                        self.atlasProcess = nil
                        let tail = (try? String(contentsOfFile: viewerDir + "/atlas.log", encoding: .utf8))?
                            .split(separator: "\n").suffix(3).joined(separator: "\n") ?? ""
                        self.alert("Atlas", "Atlas did not start on port \(atlasPort).\n\n\(clip(tail, 400))")
                    }
                    return
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { self.waitForAtlas(process, file: file, attempt: attempt + 1) }
            }
        }.resume()
    }

    // All signed-in accounts as named connections, in a fresh private file.
    func writeViewerConnection() throws -> String {
        var list: [[String: String]] = []
        for a in accounts {
            guard let token = Keychain.token(a.name) else { throw ClientError.notSignedIn(a.label) }
            list.append(["name": a.name, "endpoint": a.endpoint, "token": token])
        }
        try FileManager.default.createDirectory(atPath: viewerDir, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        let file = viewerDir + "/connection-\(UUID().uuidString).json"
        let data = try JSONSerialization.data(withJSONObject: ["connections": list])
        guard FileManager.default.createFile(atPath: file, contents: data, attributes: [.posixPermissions: 0o600]) else {
            throw ClientError.transport("Could not write the viewer's private connection file.")
        }
        return file
    }

    // At launch and quit: no connection file outlives its viewer launch, and
    // an Atlas this app started stops with it (or when its sign-in goes).
    func stopViewers() {
        if let p = atlasProcess, p.isRunning { p.terminate() }
        atlasProcess = nil
        clearViewerConnections()
    }

    func clearViewerConnections() {
        let files = (try? FileManager.default.contentsOfDirectory(atPath: viewerDir)) ?? []
        for f in files where f.hasPrefix("connection-") { try? FileManager.default.removeItem(atPath: viewerDir + "/" + f) }
    }
}

func shellQuote(_ s: String) -> String { "'" + s.replacingOccurrences(of: "'", with: "'\\''") + "'" }

// MARK: file pickers

// Shows an open panel as a sheet on the Memoir window, after the button's
// action has returned. A modal panel started from inside a SwiftUI button
// action (`runModal`) could open behind the window: the app then looked frozen
// while the invisible panel waited. A sheet stays attached to the window.
func presentOpenPanel(_ panel: NSOpenPanel, _ chosen: @escaping (URL) -> Void) {
    DispatchQueue.main.async {
        NSApp.activate(ignoringOtherApps: true)
        let done: (NSApplication.ModalResponse) -> Void = { r in
            if r == .OK, let url = panel.url { chosen(url) }
        }
        if let w = NSApp.keyWindow ?? NSApp.windows.first(where: { $0.isVisible && $0.title == "Memoir" }) {
            panel.beginSheetModal(for: w, completionHandler: done)
        } else {
            panel.level = .modalPanel
            panel.begin(completionHandler: done)
        }
    }
}
