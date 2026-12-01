// The desktop window: a grey sidebar with coloured icon tiles in three groups,
// the traffic lights over it, and pages of white rounded cards on light grey.
// It only shows what the model decoded from the status report and calls the
// model's actions. Follows light and dark.
import SwiftUI

enum Page: String, CaseIterable, Identifiable {
    case home, status, setup, viewers, memoirs, settings
    var id: String { rawValue }

    var title: String {
        switch self {
        case .home: return "Home"
        case .status: return "Status"
        case .setup: return "Setup"
        case .viewers: return "Viewers"
        case .memoirs: return "Memoirs"
        case .settings: return "Settings"
        }
    }

    var symbol: String {
        switch self {
        case .home: return "house.fill"
        case .status: return "waveform.path.ecg"
        case .setup: return "checklist"
        case .viewers: return "binoculars.fill"
        case .memoirs: return "books.vertical.fill"
        case .settings: return "gearshape.fill"
        }
    }

    var tint: Color {
        switch group {
        case 0: return Color(red: 0.98, green: 0.47, blue: 0.25)
        case 1: return Color(red: 0.20, green: 0.48, blue: 0.98)
        default: return Color(white: 0.36)
        }
    }

    var group: Int {
        switch self {
        case .home: return 0
        case .status, .setup: return 1
        case .viewers, .memoirs, .settings: return 2
        }
    }
}

final class Navigation: ObservableObject {
    @Published var page: Page = .home
}

// Offscreen snapshots cannot draw a scroll view's contents, so the snapshot
// test aid lays pages out without one (clipped at the window's height).
private struct FlatPagesKey: EnvironmentKey { static let defaultValue = false }
extension EnvironmentValues {
    var flatPages: Bool {
        get { self[FlatPagesKey.self] }
        set { self[FlatPagesKey.self] = newValue }
    }
}

// Colours for light and dark, picked to match Superwhisper's greys.
struct Theme {
    let dark: Bool
    var sidebar: Color { dark ? Color(white: 0.155) : Color(white: 0.905) }
    var content: Color { dark ? Color(white: 0.115) : Color(white: 0.953) }
    var card: Color { dark ? Color(white: 0.185) : Color(white: 0.996) }
    var selection: Color { dark ? Color(white: 0.255) : Color(white: 0.968) }
    var hairline: Color { dark ? Color.white.opacity(0.075) : Color.black.opacity(0.07) }
    var chip: Color { dark ? Color.white.opacity(0.09) : Color.black.opacity(0.055) }
    var shadow: Color { dark ? Color.black.opacity(0.35) : Color.black.opacity(0.055) }
    var pillStroke: Color { dark ? Color.white.opacity(0.16) : Color.black.opacity(0.14) }
}

extension Level {
    var color: Color {
        switch self {
        case .ok: return Color(nsColor: .systemGreen)
        case .info: return Color(nsColor: .systemGray)
        case .warn: return Color(nsColor: .systemOrange)
        case .alert: return Color(nsColor: .systemRed)
        }
    }
}

// MARK: building blocks

struct IconTile: View {
    var symbol: String
    var tint: Color
    var size: CGFloat = 22
    var body: some View {
        RoundedRectangle(cornerRadius: size * 0.26, style: .continuous)
            .fill(LinearGradient(colors: [tint.opacity(0.82), tint], startPoint: .top, endPoint: .bottom))
            .overlay(Image(systemName: symbol).font(.system(size: size * 0.5, weight: .semibold)).foregroundColor(.white))
            .frame(width: size, height: size)
            .shadow(color: Color.black.opacity(0.12), radius: 0.5, y: 0.5)
    }
}

struct StatusDot: View {
    var level: Level
    var body: some View { Circle().fill(level.color).frame(width: 8, height: 8) }
}

struct Card<Content: View>: View {
    @Environment(\.colorScheme) var scheme
    @ViewBuilder var content: () -> Content
    var body: some View {
        let t = Theme(dark: scheme == .dark)
        VStack(alignment: .leading, spacing: 0) { content() }
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(t.card).shadow(color: t.shadow, radius: 2.5, y: 1))
    }
}

struct Hairline: View {
    @Environment(\.colorScheme) var scheme
    var inset: CGFloat = 16
    var body: some View { Rectangle().fill(Theme(dark: scheme == .dark).hairline).frame(height: 1).padding(.leading, inset).padding(.trailing, 16) }
}

// Views with a hairline between each.
struct Divided: View {
    var items: [AnyView]
    var body: some View {
        ForEach(items.indices, id: \.self) { i in
            items[i]
            if i < items.count - 1 { Hairline() }
        }
    }
}

// One card row: title (with an optional status dot), grey subtitle, control on the right.
struct Row: View {
    var title: String
    var subtitle: String? = nil
    var detail: String? = nil
    var dot: Level? = nil
    var leading: AnyView? = nil
    var trailing: AnyView? = nil
    var below: AnyView? = nil
    var subtitleLines: Int? = 2
    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            if let leading { leading }
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 7) {
                    Text(title).font(.system(size: 13)).lineLimit(2).fixedSize(horizontal: false, vertical: true)
                    if let dot { StatusDot(level: dot) }
                }
                if let subtitle {
                    Text(subtitle).font(.system(size: 11.5)).foregroundColor(.secondary).lineLimit(subtitleLines).fixedSize(horizontal: false, vertical: true)
                }
                if let detail {
                    Text(detail).font(.system(size: 11)).foregroundColor(.secondary).opacity(0.85).lineLimit(3).fixedSize(horizontal: false, vertical: true)
                }
                if let below { below.padding(.top, 5) }
            }
            Spacer(minLength: 8)
            if let trailing { trailing }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
    }
}

struct SectionTitle: View {
    var text: String
    var action: (String, () -> Void)? = nil
    var body: some View {
        HStack {
            Text(text).font(.system(size: 13, weight: .semibold))
            Spacer()
            if let action {
                Button(action.0, action: action.1).buttonStyle(.plain).font(.system(size: 12)).foregroundColor(.secondary)
            }
        }
        .padding(.top, 8)
        .padding(.horizontal, 2)
    }
}

// Capsule buttons, drawn in SwiftUI so they look the same everywhere.
struct PillButtonStyle: ButtonStyle {
    var prominent = false
    func makeBody(configuration: Configuration) -> some View {
        PillLabel(label: configuration.label, prominent: prominent, pressed: configuration.isPressed)
    }
}

struct PillLabel<L: View>: View {
    @Environment(\.isEnabled) var enabled
    var label: L
    var prominent: Bool
    var pressed: Bool
    var body: some View {
        label
            .font(.system(size: 12, weight: .medium))
            .lineLimit(1)
            .padding(.horizontal, 11)
            .frame(height: 24)
            .foregroundColor(prominent ? .white : .primary)
            .background(Capsule().fill(prominent ? Color.accentColor : Color.primary.opacity(0.075)))
            .opacity(enabled ? (pressed ? 0.7 : 1) : 0.4)
            .contentShape(Capsule())
    }
}

extension View {
    func pill(_ prominent: Bool = false) -> some View { buttonStyle(PillButtonStyle(prominent: prominent)) }
}

struct Bar: View {
    var fraction: Double
    var color: Color = .accentColor
    var height: CGFloat = 5
    var body: some View {
        GeometryReader { g in
            ZStack(alignment: .leading) {
                Capsule().fill(Color.primary.opacity(0.09))
                if fraction > 0 { Capsule().fill(color).frame(width: max(height, g.size.width * min(1, fraction))) }
            }
        }
        .frame(height: height)
    }
}

struct DashedSquare: View {
    var body: some View {
        RoundedRectangle(cornerRadius: 3.5, style: .continuous)
            .stroke(style: StrokeStyle(lineWidth: 1.3, dash: [2.6, 2.2]))
            .foregroundColor(.secondary)
            .frame(width: 13, height: 13)
            .frame(width: 18)
    }
}

struct CheckedSquare: View {
    var body: some View {
        Image(systemName: "checkmark.square.fill").font(.system(size: 15)).foregroundColor(Color(nsColor: .systemGreen)).frame(width: 18)
    }
}

struct KeyChip: View {
    @Environment(\.colorScheme) var scheme
    var key: String
    var body: some View {
        Text(key).font(.system(size: 11, weight: .medium)).foregroundColor(.secondary)
            .padding(.horizontal, 6).frame(minWidth: 20, minHeight: 20)
            .background(RoundedRectangle(cornerRadius: 5, style: .continuous).fill(Theme(dark: scheme == .dark).chip))
    }
}


// MARK: window

struct RootView: View {
    @ObservedObject var model: MemoirModel
    @ObservedObject var nav: Navigation
    @Environment(\.colorScheme) var scheme

    var body: some View {
        let t = Theme(dark: scheme == .dark)
        HStack(spacing: 0) {
            Sidebar(model: model, nav: nav)
                .frame(width: 185)
                .background(t.sidebar)
            Rectangle().fill(t.hairline).frame(width: 1)
            PageView(model: model, nav: nav)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(t.content)
        }
        .ignoresSafeArea()
    }
}

struct Sidebar: View {
    @ObservedObject var model: MemoirModel
    @ObservedObject var nav: Navigation
    @Environment(\.colorScheme) var scheme

    var body: some View {
        let t = Theme(dark: scheme == .dark)
        VStack(alignment: .leading, spacing: 0) {
            // Below the title bar, which keeps clicks for moving the window.
            Color.clear.frame(height: 64)
            ForEach(0..<3) { g in
                VStack(spacing: 3) {
                    ForEach(Page.allCases.filter { $0.group == g }) { p in row(p, t) }
                }
                if g < 2 { Color.clear.frame(height: 14) }
            }
            Spacer()
            productPill(t)
        }
        .padding(.horizontal, 10)
        .padding(.bottom, 14)
    }

    func row(_ p: Page, _ t: Theme) -> some View {
        Button { nav.page = p } label: {
            HStack(spacing: 9) {
                IconTile(symbol: p.symbol, tint: p.tint)
                Text(p.title).font(.system(size: 13.5)).foregroundColor(.primary)
                Spacer(minLength: 4)
                badge(p)
            }
            .padding(.horizontal, 8)
            .frame(height: 32)
            .background(RoundedRectangle(cornerRadius: 9, style: .continuous)
                .fill(nav.page == p ? t.selection : Color.clear)
                .shadow(color: nav.page == p ? t.shadow : .clear, radius: 1, y: 0.5))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder func badge(_ p: Page) -> some View {
        switch p {
        case .status:
            if model.memoirLevel() >= .warn { StatusDot(level: model.memoirLevel()) }
        case .setup:
            if let s = model.setupProgress(), s.done < s.total {
                Text("\(s.done)/\(s.total)").font(.system(size: 11, weight: .medium)).foregroundColor(.secondary)
            }
        default: EmptyView()
        }
    }

    // "Memoir" and the server's version, from the first account whose server gave one.
    var serverVersion: String? {
        model.accounts.lazy.compactMap { a in model.states[a.name].flatMap { model.version($0) } }.first.map { clip($0, 24) }
    }

    func productPill(_ t: Theme) -> some View {
        HStack(spacing: 7) {
            Text("Memoir").font(.system(size: 14.5, weight: .semibold)).foregroundColor(.secondary)
            if let v = serverVersion {
                Text(v).font(.system(size: 9.5, weight: .bold)).foregroundColor(t.dark ? Color(white: 0.12) : .white)
                    .padding(.horizontal, 5).padding(.vertical, 2)
                    .background(RoundedRectangle(cornerRadius: 4, style: .continuous).fill(Color.secondary.opacity(0.75)))
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: 36)
        .background(RoundedRectangle(cornerRadius: 18, style: .circular).strokeBorder(t.pillStroke, lineWidth: 1.2))
        .help(serverVersion.map { "Memoir server \($0)" } ?? "Memoir")
    }
}

struct PageView: View {
    @ObservedObject var model: MemoirModel
    @ObservedObject var nav: Navigation
    @Environment(\.colorScheme) var scheme
    @Environment(\.flatPages) var flat

    var body: some View {
        let t = Theme(dark: scheme == .dark)
        VStack(spacing: 0) {
            HStack {
                Text(nav.page.title).font(.system(size: 14, weight: .semibold))
                Spacer()
                HStack(spacing: 6) {
                    Image(systemName: model.phase == .notSetUp ? "person.crop.circle.badge.plus" : "person.crop.circle").font(.system(size: 12))
                    Text(selected).font(.system(size: 12)).lineLimit(1)
                }
                .foregroundColor(.secondary)
                .padding(.horizontal, 12)
                .frame(height: 28)
                .background(Capsule().fill(t.card).shadow(color: t.shadow, radius: 2, y: 0.5))
                .help(model.accounts.map { "\($0.name): \($0.endpoint)" }.joined(separator: "\n"))
            }
            .padding(.horizontal, 22)
            .frame(height: 56)
            if flat {
                Color.clear.overlay(PageBody(model: model, nav: nav), alignment: .top).clipped()
            } else {
                ScrollView { PageBody(model: model, nav: nav) }
            }
            Footer(model: model)
        }
    }

    // The accounts the settings file selects: "personal · owner", "personal, team", or "Not set up".
    var selected: String {
        switch model.phase {
        case .starting: return "Checking…"
        case .notSetUp: return "Not set up"
        case .failed: return "Not checked"
        case .ready: break
        }
        let a = model.accounts
        if a.count == 1 {
            let view = model.states[a[0].name]?.contract?.view
            return a[0].name + (view == "owner" ? " · owner" : view == "external" ? " · member" : "")
        }
        return a.map(\.name).joined(separator: ", ")
    }
}

// One page's cards, without the header and footer.
struct PageBody: View {
    @ObservedObject var model: MemoirModel
    @ObservedObject var nav: Navigation
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            switch nav.page {
            case .home: HomePage(model: model, nav: nav)
            case .status: StatusPage(model: model, nav: nav)
            case .setup: SetupPage(model: model, nav: nav)
            case .viewers: ViewersPage(model: model, nav: nav)
            case .memoirs: MemoirsPage(model: model, nav: nav)
            case .settings: SettingsPage(model: model)
            }
        }
        .padding(.horizontal, 22)
        .padding(.top, 2)
        .padding(.bottom, 18)
    }
}

// Busy work, the last problem, or the keyboard shortcuts.
struct Footer: View {
    @ObservedObject var model: MemoirModel
    var body: some View {
        HStack(spacing: 6) {
            if let busy = model.busy {
                ProgressView().controlSize(.small).scaleEffect(0.8)
                Text("\(busy)…").font(.system(size: 12)).foregroundColor(.secondary)
            } else if let m = model.lastMessage {
                Image(systemName: "exclamationmark.triangle.fill").foregroundColor(Level.warn.color).font(.system(size: 11))
                Text(clip(m, 90)).font(.system(size: 12)).foregroundColor(.secondary).help(m)
                Button("Dismiss") { model.lastMessage = nil }.buttonStyle(.plain).font(.system(size: 12, weight: .medium)).foregroundColor(.accentColor)
            } else {
                KeyChip(key: "⌘")
                KeyChip(key: "1–\(Page.allCases.count)")
                Text("Switch page").font(.system(size: 12)).foregroundColor(.secondary)
                Color.clear.frame(width: 14, height: 1)
                KeyChip(key: "⌘")
                KeyChip(key: "R")
                Text("Check now").font(.system(size: 12)).foregroundColor(.secondary)
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: 40)
    }
}

// A local path in full, selectable, in the request box's grey.
struct PathLine: View {
    var text: String
    var body: some View {
        Text(text).font(.system(size: 11.5, design: .monospaced)).textSelection(.enabled)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, 9).padding(.vertical, 6)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 7, style: .continuous).fill(Color.primary.opacity(0.055)))
    }
}

// Shown while the app has no account to show: its settings file is missing or
// refused, or the status check itself did not run. Says so plainly, with what
// to do, on Home, Status, Setup and Settings.
struct SetupNotice: View {
    @ObservedObject var model: MemoirModel
    var body: some View {
        switch model.phase {
        case .notSetUp: notSetUp
        case .failed: failed
        default: EmptyView()
        }
    }

    func small(_ s: String) -> some View {
        Text(s).font(.system(size: 11.5)).foregroundColor(.secondary).fixedSize(horizontal: false, vertical: true)
    }

    var notSetUp: some View {
        let missing = model.settingsError == "settings_missing"
        return Card {
            VStack(alignment: .leading, spacing: 8) {
                HStack(alignment: .center, spacing: 12) {
                    IconTile(symbol: "person.crop.circle.badge.plus", tint: Page.status.tint, size: 28)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(missing ? "Memoir Menu is not set up yet" : "Memoir Menu's settings file cannot be used").font(.system(size: 13, weight: .semibold))
                        small("Memoir Menu shows the accounts named in its settings file. "
                              + (missing ? "That file does not exist yet:" : "That file exists, but it or the accounts file it names was refused:"))
                    }
                    Spacer(minLength: 0)
                }
                PathLine(text: tildePath(model.settingsFile))
                small("The Mac installer (tools/install-mac.py) creates it. By hand, it is a private file (mode 600) containing")
                PathLine(text: "{\"accountsFile\":\"accounts.json\",\"accounts\":[\"name\"]}")
                small("beside the private accounts file every Memoir client on this Mac shares (docs/independent-clients.md). The credentials live in that accounts file, never in this app."
                      + (missing ? "" : " Both files must be private (mode 600) with no symbolic link in their path; the settings hold only accountsFile and accounts, naming one to 32 accounts that exist in the accounts file."))
                if let request = model.notSetUpRequest() {
                    AIRequestBox(intro: "To set it up, ask your AI assistant:", text: request, copy: model.copy).padding(.top, 2)
                }
            }
            .padding(16)
        }
    }

    var failed: some View {
        Card {
            VStack(alignment: .leading, spacing: 8) {
                HStack(alignment: .center, spacing: 12) {
                    IconTile(symbol: "exclamationmark.triangle.fill", tint: Level.warn.color, size: 28)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("The status check did not run").font(.system(size: 13, weight: .semibold))
                        small(model.checkFailure?.sentence ?? "")
                    }
                    Spacer(minLength: 0)
                }
                if let detail = model.checkFailure?.detail, !detail.isEmpty { PathLine(text: detail) }
                small("Memoir Menu shows what its status script reports. The script runs with Node 24 and reaches Memoir through the Memoir clients' common code; nothing was asked of your server this time. The Status page has a request for your AI assistant.")
            }
            .padding(16)
        }
    }
}

// Words for the monitor's requests and workers.
enum Work {
    static func saveLine(_ r: [String: Any]) -> String {
        let status = (r["status"] as? String ?? "").replacingOccurrences(of: "_", with: " ")
        let who = (r["submitter"] as? [String: Any]).flatMap { s in s["you"] as? Bool == true ? nil : s["name"] as? String }
        return "Save: \(clip(r["title"] as? String ?? "Untitled", 60))" + (status.isEmpty ? "" : " · \(clip(status, 40))") + (who.map { " · from \(clip($0, 40))" } ?? "")
    }

    // What is happening to one save, in words.
    static func saveState(_ r: [String: Any], stopped: Bool) -> String {
        let task = r["task"] as? [String: Any]
        if stopped { return "Waiting: the processor is stopped" }
        guard let t = task else { return "Waiting for a scribe to pick it up" }
        if (t["processing"] as? [String: Any])?["state"] as? String == "attention_required" { return "Needs attention: its scribe cannot go on" }
        if t["paused"] as? Bool == true { return "Paused: its scribe will continue when the pause ends" }
        return "A scribe is writing it into pages"
    }

    static func workerName(_ w: [String: Any]) -> String {
        let role = w["role"] as? String ?? w["kind"] as? String ?? "scribe"
        return ["memory": "Memory scribe", "issue": "Issue scribe", "reorganization": "Reorganization scribe", "reviewer": "Reviewer", "editor": "Editor", "report": "Report scribe"][role] ?? clip(role.capitalized, 40)
    }

    static func workerLine(_ w: [String: Any]) -> String {
        let state = w["paused"] as? Bool == true ? "paused" : (w["state"] as? String ?? "working")
        let title = (w["title"] as? String).flatMap { $0.isEmpty ? nil : ": " + clip($0, 50) } ?? ""
        return "\(workerName(w))\(title) · \(clip(state.replacingOccurrences(of: "_", with: " "), 40))"
    }
}

// A request for the person's AI assistant, written out in full, with a small
// Copy button that copies exactly that text. The app never repairs Memoir itself.
struct AIRequestBox: View {
    var intro: String = "Ask your AI assistant"
    var text: String
    var copy: (String) -> Void
    @State private var copied = false
    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack(spacing: 5) {
                Image(systemName: "sparkles").font(.system(size: 10.5)).foregroundColor(.secondary)
                Text(intro).font(.system(size: 11.5, weight: .medium)).foregroundColor(.secondary)
                Spacer(minLength: 6)
                Button {
                    copy(text)
                    copied = true
                    DispatchQueue.main.asyncAfter(deadline: .now() + 1.6) { copied = false }
                } label: {
                    Label(copied ? "Copied" : "Copy", systemImage: copied ? "checkmark" : "doc.on.doc")
                        .font(.system(size: 11, weight: .medium))
                }
                .buttonStyle(.plain)
                .foregroundColor(.accentColor)
                .help("Copies this exact text, to paste into your AI assistant")
            }
            Text(text).font(.system(size: 11.5, design: .monospaced)).textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, 9).padding(.vertical, 7)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(RoundedRectangle(cornerRadius: 7, style: .continuous).fill(Color.primary.opacity(0.055)))
        }
    }
}

// The owner's idea, on Home and at the foot of Setup: this app shows the
// strict minimum; the rest of Memoir starts with its onboarding.
struct MoreWithMemoir: View {
    @ObservedObject var model: MemoirModel
    var body: some View {
        Card {
            VStack(alignment: .leading, spacing: 8) {
                HStack(alignment: .center, spacing: 12) {
                    IconTile(symbol: "sparkles", tint: Color(red: 0.55, green: 0.35, blue: 0.95), size: 28)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("There is much more you can do with Memoir").font(.system(size: 13, weight: .semibold))
                        Text("A daily harvest, moving an older memory in, letting Memoir take over from skills: ask your AI assistant to go through Memoir's onboarding with you.")
                            .font(.system(size: 11.5)).foregroundColor(.secondary).fixedSize(horizontal: false, vertical: true)
                    }
                    Spacer(minLength: 0)
                }
                AIRequestBox(intro: "Ask your AI assistant:", text: model.onboardingRequest, copy: model.copy)
            }
            .padding(16)
        }
    }
}

// MARK: Home

struct ActivityItem: Identifiable {
    let id = UUID()
    var text: String
    var source: String
    var symbol: String
    var tint: Color
    var when: String
}

struct HomePage: View {
    @ObservedObject var model: MemoirModel
    @ObservedObject var nav: Navigation

    var body: some View {
        SetupNotice(model: model)
        Card {
            Row(title: model.statusLine(), subtitle: model.checkedTitle(), dot: model.level(),
                trailing: AnyView(Button("Details") { nav.page = detailsPage }.pill()))
        }
        let stats = self.stats()
        if !stats.isEmpty {
            Card {
                VStack(alignment: .leading, spacing: 10) {
                    Text("At a glance").font(.system(size: 13)).foregroundColor(.secondary)
                    HStack(alignment: .top, spacing: 8) {
                        ForEach(stats.indices, id: \.self) { i in
                            VStack(alignment: .leading, spacing: 3) {
                                Text(stats[i].0).font(.system(size: 17, weight: .semibold)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.7)
                                Text(stats[i].1).font(.system(size: 11.5)).foregroundColor(.secondary).lineLimit(1).minimumScaleFactor(0.85)
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 14)
            }
        }
        if model.phase == .ready {
            SectionTitle(text: "Recent activity", action: ("See status", { nav.page = .status }))
            let items = recent()
            if items.isEmpty {
                Card { Row(title: "Nothing in progress", subtitle: readable ? "No save or scribe work is in progress on the server." : "The server's activity could not be read. Status says why.") }
            }
            ForEach(items) { item in
                Card {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(item.text).font(.system(size: 13.5)).lineLimit(2).fixedSize(horizontal: false, vertical: true)
                        HStack(spacing: 6) {
                            IconTile(symbol: item.symbol, tint: item.tint, size: 16)
                            Text(item.source).font(.system(size: 12)).foregroundColor(.secondary)
                            Text("·").font(.system(size: 12)).foregroundColor(.secondary)
                            Text(item.when).font(.system(size: 12)).foregroundColor(.secondary)
                        }
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 12)
                }
            }
        }
        SectionTitle(text: "More with Memoir")
        MoreWithMemoir(model: model)
    }

    // Setup while there is something to set up, Status otherwise.
    var detailsPage: Page {
        switch model.phase {
        case .notSetUp: return .setup
        case .ready: return model.setupComplete() ? .status : .setup
        default: return .status
        }
    }

    // At least one account's activity was read.
    var readable: Bool { model.accounts.contains { model.states[$0.name]?.monitor != nil } }

    // Up to three numbers, only what the server gave: saves in progress and
    // scribes at work once an account's activity was read, and the last AI
    // session once the server's reading history answered.
    func stats() -> [(String, String)] {
        var s: [(String, String)] = []
        guard model.phase == .ready else { return s }
        if readable {
            let w = model.writing()
            s.append(("\(w.saves)", w.saves == 1 ? "Save in progress" : "Saves in progress"))
            s.append(("\(w.scribes)", w.scribes == 1 ? "Scribe at work" : "Scribes at work"))
        }
        let sessions = model.accounts.compactMap { model.states[$0.name]?.aiSessions }
        if let at = model.accounts.compactMap({ model.states[$0.name]?.lastAISession }).max() { s.append((upperFirst(relativeDate(at)), "Last AI session")) }
        else if !sessions.isEmpty { s.append((sessions.contains { $0 > 0 } ? "Seen" : "None yet", "AI session")) }
        return s
    }

    // Work in progress: saves, then scribes.
    func recent() -> [ActivityItem] {
        var now: [ActivityItem] = []
        let blue = Page.status.tint
        for a in model.accounts {
            guard let s = model.states[a.name], s.monitor != nil else { continue }
            for r in s.requests {
                let status = (r["status"] as? String ?? "").replacingOccurrences(of: "_", with: " ")
                now.append(ActivityItem(text: clip(r["title"] as? String ?? "Untitled save", 120), source: a.name, symbol: "square.and.pencil", tint: blue, when: status.isEmpty ? "save in progress" : "save \(clip(status, 40))"))
            }
            for w in s.workers {
                now.append(ActivityItem(text: Work.workerLine(w), source: a.name, symbol: "pencil.and.outline", tint: blue, when: "now"))
            }
        }
        return Array(now.prefix(6))
    }
}

// MARK: Status

// The menu bar's quill, small: writing while a scribe works, still while a save waits.
struct WritingIcon: View {
    var writing: Bool
    @Environment(\.flatPages) var flat
    var body: some View {
        Group {
            if writing && !flat {
                TimelineView(.periodic(from: .now, by: 0.11)) { ctx in
                    frame(Int(ctx.date.timeIntervalSinceReferenceDate / 0.11) % Icons.scribeFrames.count)
                }
            } else {
                frame(writing ? 3 : nil)
            }
        }
        .frame(width: 18, height: 15)
    }
    func frame(_ i: Int?) -> some View {
        Image(nsImage: i.map { Icons.scribeFrames[$0] } ?? Icons.scribeResting).renderingMode(.template).resizable()
            .aspectRatio(contentMode: .fit).foregroundColor(writing ? Page.status.tint : .secondary)
    }
}

// One part of a memoir card: what the part is called, its current value, what
// that value means now, and (in grey, after an i) what the part is.
struct PartRow: View {
    var part: String
    var value: String
    var meaning: String
    var about: String
    var dot: Level? = nil
    var below: AnyView? = nil
    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(alignment: .firstTextBaseline, spacing: 7) {
                Text(part).font(.system(size: 13, weight: .semibold))
                Text(value).font(.system(size: 13)).lineLimit(1)
                if let dot { StatusDot(level: dot).alignmentGuide(.firstTextBaseline) { $0[.bottom] - 1 } }
                Spacer(minLength: 0)
            }
            Text(meaning).font(.system(size: 11.5)).fixedSize(horizontal: false, vertical: true)
            if let below { below.padding(.vertical, 3) }
            HStack(alignment: .firstTextBaseline, spacing: 5) {
                Image(systemName: "info.circle").font(.system(size: 10))
                Text(about).fixedSize(horizontal: false, vertical: true)
            }
            .font(.system(size: 11)).foregroundColor(.secondary)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
    }
}

struct StatusPage: View {
    @ObservedObject var model: MemoirModel
    @ObservedObject var nav: Navigation

    var body: some View {
        let lv = model.memoirLevel()
        Card {
            Row(title: model.memoirLine(), subtitle: model.checkedTitle(), dot: lv)
            if lv >= .warn {
                AIRequestBox(intro: "Something needs a look. This app never repairs Memoir itself; ask your AI assistant:",
                             text: model.troubleRequest(), copy: model.copy)
                    .padding(.horizontal, 16).padding(.bottom, 10)
            }
            HStack(spacing: 8) {
                Text("Checked every 2 minutes, every 15 seconds while Memoir writes.").font(.system(size: 11)).foregroundColor(.secondary)
                Spacer()
                Button(model.checking ? "Checking…" : "Check now") { model.refreshActivity() }.pill(true).disabled(model.checking)
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 12)
        }
        SetupNotice(model: model)
        ForEach(model.accounts) { a in
            SectionTitle(text: a.name)
            Card { Divided(items: rows(a)) }
        }
        SectionTitle(text: "How this works")
        Card { Divided(items: howItWorks()) }
    }

    // The client, the server, and what happens to a save.
    func howItWorks() -> [AnyView] {
        let hosts = Array(Set(model.accounts.map(\.host))).sorted().joined(separator: ", ")
        let version = model.accounts.lazy.compactMap { model.states[$0.name]?.contract?.version }.first
        func row(_ symbol: String, _ tint: Color, _ title: String, _ text: String) -> AnyView {
            AnyView(Row(title: title, subtitle: text, leading: AnyView(IconTile(symbol: symbol, tint: tint, size: 26)), subtitleLines: nil))
        }
        return [
            row("menubar.rectangle", Page.home.tint, "This app is a client",
                "Memoir Menu runs on this Mac and holds no credential. Its status script asks your Memoir server through the Memoir clients' common code, as the accounts its settings file names, and the app shows the answer. It only reads: it never sends saves, changes memory or restarts anything."),
            row("server.rack", Page.status.tint, "Your Memoir server",
                (hosts.isEmpty ? "Where your memoir lives." : "Where your memoir lives: \(hosts)" + (version.map { ", Memoir \(clip($0, 40))" } ?? "") + ".")
                + " Your AI hosts (Claude, Codex…) connect to it too: they read memory there and send it saves. Its processor and scribes do the writing, on the server, not on this Mac."),
            row("square.and.pencil", Color(red: 0.55, green: 0.35, blue: 0.95), "From a save to memory",
                "1. Your AI sends a save: something worth remembering from your conversation. 2. The processor hands it to a scribe, an AI worker that finds the pages it belongs in and writes it there. 3. Once written, it leaves In progress and you find it in your pages, usually within minutes."),
        ]
    }

    func rows(_ a: Account) -> [AnyView] {
        guard let s = model.states[a.name] else {
            return [AnyView(Row(title: model.checking ? "Checking…" : "Not checked", subtitle: a.endpoint))]
        }
        var rows: [AnyView] = []
        let owner = s.contract?.view == "owner"
        // 1. The memoir: which one, where, and how this account sees it.
        let seen = s.contract == nil ? "" : owner ? " The account is the owner: you see every account's saves." : " The account is a member: you see only this account's saves."
        rows.append(AnyView(PartRow(part: "Memoir", value: s.memoirName.map { clip($0, 60) } ?? a.name,
                                    meaning: upperFirst(model.summary(a)) + ".",
                                    about: "The memoir the account \(a.name) reads, on the server \(a.host)" + (s.contract?.version.map { " (Memoir \(clip($0, 40)))" } ?? "") + "." + seen,
                                    dot: model.level(a),
                                    below: owner ? AnyView(renameNote()) : nil)))
        guard s.monitor != nil else { return rows }
        // 2. The processor.
        let waiting = s.waiting
        let pl: Level = s.processor == "running" ? .ok : s.processor == "stopped" && waiting ? .alert : .info
        var meaning: String
        switch s.processor {
        case "running": meaning = "It is up, so saves get handed to scribes as they arrive."
        case "stopped": meaning = waiting ? "The saves below wait; nothing is lost, and they are written once it runs." : "It is not running, so nothing is processed: a save sent now waits until it runs."
        default: meaning = "The server does not report whether its processor runs. Saves being written are the sign that it works."
        }
        meaning += " " + healthMeaning(s.healthState)
        if s.healthState != "no_recorded_problem", let m = s.health["message"] as? String, !m.isEmpty { meaning += " Server says: " + clip(m, 220) }
        rows.append(AnyView(PartRow(part: "Processor", value: Words.processor(s.processor) + " · " + Words.health(s.healthState),
                                    meaning: meaning,
                                    about: "The server's background worker. It hands each save to a scribe and keeps their work moving. \"Running\" means the process is up, not that the AI service is answering.",
                                    dot: pl)))
        if let av = s.monitor?["availability"] as? [String: Any], let state = av["state"] as? String {
            rows.append(AnyView(PartRow(part: "Availability", value: Words.availability(state),
                                        meaning: (av["message"] as? String).map { clip($0, 220) } ?? "The server limits this memoir for now.",
                                        about: "Whether the server lets this memoir work right now, for example while it is paused or updated.", dot: .warn)))
        }
        // 3. In progress: saves not yet written, and the scribes writing them.
        let stopped = s.processor == "stopped"
        let saveTasks = Set(s.requests.compactMap { ($0["task"] as? [String: Any])?["id"] as? String })
        let others = s.workers.filter { !saveTasks.contains($0["id"] as? String ?? "") }
        let n = s.requests.count, k = others.count
        let value = n + k == 0 ? "Nothing" : [n > 0 ? (n == 1 ? "1 save" : "\(n) saves") : nil, k > 0 ? (k == 1 ? "1 other task" : "\(k) other tasks") : nil].compactMap { $0 }.joined(separator: ", ")
        var inMeaning: String
        if n + k > 0 {
            inMeaning = stopped ? "Waiting for the processor to run." : "On \(n == 1 ? "its" : "their") way into your pages: the quill moves while a scribe writes. Each save leaves this list once written."
        } else if stopped {
            // Nothing waits, but nothing would be written either: not "all written".
            inMeaning = "Nothing is waiting on the server. Its processor is not running, so a save sent now waits here until it runs."
            if let done = s.completedSaves, done > 0 { inMeaning += " The server lists \(done) recently written save\(done == 1 ? "" : "s")." }
        } else if s.processor == "running" {
            inMeaning = "Every save sent so far is written into pages."
        } else {
            inMeaning = "No save is waiting on the server."
        }
        rows.append(AnyView(PartRow(part: "In progress", value: value, meaning: inMeaning,
                                    about: "A save is something your AI sent to remember. A scribe is the AI worker that writes it into the right pages, on the server.",
                                    dot: n + k == 0 ? nil : stopped ? .alert : .ok,
                                    below: n + k == 0 ? nil : AnyView(workList(s.requests, others, stopped: stopped, more: s.requests.count + s.workers.count > 12 || s.monitor?["next"] is String || s.monitor?["workersTruncated"] as? Bool == true)))))
        return rows
    }

    // Owners asked to rename the memoir here; the server has no command for it yet,
    // so the name stays read-only and the card says so.
    func renameNote() -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 5) {
            Image(systemName: "pencil.slash").font(.system(size: 10.5))
            Text("Renaming is not possible yet: the Memoir server has no command for renaming a memoir, so this name is read-only here.")
                .fixedSize(horizontal: false, vertical: true)
        }
        .font(.system(size: 11.5)).foregroundColor(.secondary)
    }

    func healthMeaning(_ state: String) -> String {
        switch state {
        case "no_recorded_problem": return "No processing problem is recorded."
        case "retry_scheduled": return "A request to the AI service failed; it tries again by itself."
        case "attention_required": return "Something needs a person to look at it."
        case "resource_paused": return "Paused on purpose (for example a daily limit); work resumes when the pause ends."
        default: return ""
        }
    }

    // Each save with the small quill, and what is happening to it.
    func workList(_ saves: [[String: Any]], _ others: [[String: Any]], stopped: Bool, more: Bool) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(Array(saves.prefix(8).enumerated()), id: \.offset) { _, r in
                let task = r["task"] as? [String: Any]
                let writing = !stopped && task != nil && task?["paused"] as? Bool != true
                HStack(alignment: .top, spacing: 7) {
                    WritingIcon(writing: writing)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(Work.saveLine(r)).font(.system(size: 12)).lineLimit(1)
                        Text(Work.saveState(r, stopped: stopped)).font(.system(size: 11)).foregroundColor(.secondary)
                    }
                }
            }
            ForEach(Array(others.prefix(4).enumerated()), id: \.offset) { _, w in
                HStack(alignment: .top, spacing: 7) {
                    WritingIcon(writing: !stopped && w["paused"] as? Bool != true)
                    Text(Work.workerLine(w)).font(.system(size: 12)).lineLimit(1)
                }
            }
            if more { Text("More not shown").font(.system(size: 11)).foregroundColor(.secondary) }
        }
    }
}

// MARK: Setup

struct SetupPage: View {
    @ObservedObject var model: MemoirModel
    @ObservedObject var nav: Navigation

    var body: some View {
        let progress = model.setupProgress()
        Card {
            VStack(alignment: .leading, spacing: 10) {
                HStack(alignment: .firstTextBaseline) {
                    Text(progress.map { $0.done == $0.total ? "Memoir works" : "\($0.done) of \($0.total) done" } ?? "Checking…")
                        .font(.system(size: 17, weight: .semibold))
                    Spacer()
                    Button(model.checking ? "Checking…" : "Check again") { model.refreshActivity() }.pill().disabled(model.checking)
                }
                Bar(fraction: progress.map { Double($0.done) / Double($0.total) } ?? 0, color: Color(nsColor: .systemGreen), height: 6)
                Text("The strict minimum for Memoir to work. Each step is detected from your server, as the account this app's settings file names; there is nothing to tick.")
                    .font(.system(size: 11.5)).foregroundColor(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            .padding(16)
        }
        SetupNotice(model: model)
        Card {
            Divided(items: SetupStep.allCases.map { AnyView(stepRow($0)) })
        }
        SectionTitle(text: "More with Memoir")
        MoreWithMemoir(model: model)
    }

    func stepRow(_ step: SetupStep) -> some View {
        let state = model.stageState(step)
        let done = state?.done == true
        let toSettings = (step == .server || step == .account) && !done && state != nil
        let request = model.setupRequest(step)
        let facts = state?.facts ?? []
        return Row(title: "\(step.rawValue + 1). \(step.title)",
                   subtitle: state?.detail ?? "Checking…",   // as written: it may start with an account name, which is case-sensitive
                   detail: step.help,
                   leading: done ? AnyView(CheckedSquare()) : AnyView(DashedSquare()),
                   trailing: toSettings ? AnyView(Button("Settings") { nav.page = .settings }.pill()) : nil,
                   below: facts.isEmpty && request == nil ? nil : AnyView(VStack(alignment: .leading, spacing: 4) {
                       if !facts.isEmpty {
                           Text("What was checked").font(.system(size: 11, weight: .semibold)).foregroundColor(.secondary)
                           ForEach(facts.indices, id: \.self) { i in
                               HStack(alignment: .firstTextBaseline, spacing: 5) {
                                   Image(systemName: done ? "checkmark" : "magnifyingglass").font(.system(size: 9, weight: .semibold))
                                       .foregroundColor(done ? Color(nsColor: .systemGreen) : .secondary)
                                   Text(facts[i]).font(.system(size: 11.5)).fixedSize(horizontal: false, vertical: true)
                               }
                           }
                       }
                       if let request {
                           AIRequestBox(intro: "To finish this step, ask your AI assistant:", text: request, copy: model.copy).padding(.top, 4)
                       }
                   }))
    }
}

// MARK: Viewers

struct ViewersPage: View {
    @ObservedObject var model: MemoirModel
    @ObservedObject var nav: Navigation

    var body: some View {
        ForEach(Viewer.allCases) { v in
            let installed = model.viewerInstalled(v)
            Card {
                HStack(alignment: .center, spacing: 12) {
                    IconTile(symbol: v == .orb ? "atom" : "map.fill",
                             tint: v == .orb ? Color(red: 0.55, green: 0.35, blue: 0.95) : Color(red: 0.10, green: 0.65, blue: 0.62), size: 34)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(v.title).font(.system(size: 13.5, weight: .semibold))
                        Text(v.text).font(.system(size: 11.5)).foregroundColor(.secondary).fixedSize(horizontal: false, vertical: true)
                        if !installed {
                            Text("\(v.appName) is not in \(tildePath(Config.home + "/Applications")). It comes with the Mac installation (tools/install-mac.py), or can be built by hand: \(v.buildCommand).")
                                .font(.system(size: 11.5)).fixedSize(horizontal: false, vertical: true).textSelection(.enabled).padding(.top, 2)
                        }
                    }
                    Spacer(minLength: 8)
                    if installed { Button("Open \(v.title)") { model.openViewer(v) }.pill(true) }
                }
                .padding(16)
            }
        }
        Text("Orb and Atlas are Memoir's viewers. The Mac installation puts them in \(tildePath(Config.home + "/Applications")); each has its own settings and uses the private accounts file the Memoir clients on this Mac share. This app only opens them.")
            .font(.system(size: 11.5)).foregroundColor(.secondary).padding(.horizontal, 4).padding(.top, 2)
            .fixedSize(horizontal: false, vertical: true)
    }
}

// MARK: Memoirs

struct MemoirsPage: View {
    @ObservedObject var model: MemoirModel
    @ObservedObject var nav: Navigation

    var body: some View {
        if model.phase == .notSetUp {
            Card { Row(title: "No memoir to show yet", subtitle: "Memoir Menu is not set up yet. Setup says what is missing.",
                       trailing: AnyView(Button("Setup") { nav.page = .setup }.pill())) }
        } else if model.phase == .failed {
            Card { Row(title: "Not checked", subtitle: "The status check did not run. Status says why.",
                       trailing: AnyView(Button("Status") { nav.page = .status }.pill())) }
        }
        ForEach(model.accounts) { a in
            let s = model.states[a.name]
            Card {
                HStack(alignment: .center, spacing: 12) {
                    IconTile(symbol: s?.contract?.view == "owner" ? "person.fill" : "person.2.fill", tint: Page.status.tint, size: 34)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(s?.memoirName.map { clip($0, 60) } ?? a.name).font(.system(size: 13.5, weight: .semibold))
                        Text("Account \(a.name) · \(Words.role(s?.contract?.view)) · \(a.host)").font(.system(size: 11.5)).foregroundColor(.secondary)
                        Text(s?.contract?.identity.map { "Memoir identity \(clip($0, 80))" } ?? "Memoir identity not known yet")
                            .font(.system(size: 11, design: .monospaced)).foregroundColor(.secondary).textSelection(.enabled)
                    }
                    Spacer(minLength: 8)
                }
                .padding(16)
            }
        }
        SectionTitle(text: "Obsidian")
        Card {
            if model.obsidianInstalled {
                Row(title: "Obsidian copy",
                    subtitle: "One refresh of your Obsidian vault, run by the Mac installation's export (\(tildePath(model.obsidianLauncher))). The export has its own settings for the vault and the memoirs it copies.",
                    trailing: AnyView(Button("Refresh Obsidian copy") { model.refreshObsidian() }.pill(true).disabled(model.busy != nil)),
                    below: model.obsidianResult.map { AnyView(result($0)) },
                    subtitleLines: nil)
            } else {
                Row(title: "Obsidian copy",
                    subtitle: "The Obsidian export comes with the Mac installation (tools/install-mac.py). Once it is installed, a Refresh Obsidian copy button appears here.",
                    subtitleLines: nil)
            }
        }
    }

    // The last refresh: whether it succeeded, and the launcher's last output line.
    func result(_ r: ObsidianResult) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 5) {
                Image(systemName: r.ok ? "checkmark.circle.fill" : "xmark.octagon.fill").font(.system(size: 11))
                    .foregroundColor(r.ok ? Level.ok.color : Level.alert.color)
                Text(r.ok ? "The last refresh succeeded (\(relative(r.at)))." : "The last refresh did not succeed (\(relative(r.at))).").font(.system(size: 11.5))
            }
            PathLine(text: r.line)
        }
    }
}

// MARK: Settings (read-only: the accounts come from the settings file)

struct SettingsPage: View {
    @ObservedObject var model: MemoirModel

    var body: some View {
        SetupNotice(model: model)
        SectionTitle(text: "Accounts in use")
        Card {
            if model.accounts.isEmpty {
                Row(title: model.phase == .starting ? "Checking…" : "No account", subtitle: "This app shows the accounts its settings file names.")
            }
            Divided(items: model.accounts.map { a in
                let s = model.states[a.name]
                let facts: [String?] = [Words.role(s?.contract?.view), s?.contract?.identity.map { "memoir \(clip($0, 40))" },
                                        a.placementProof ? "endpoint proved by signature before the credential is sent" : nil]
                return AnyView(Row(title: a.name, subtitle: a.endpoint, detail: facts.compactMap { $0 }.joined(separator: " · "),
                                   dot: s.map { _ in model.level(a) }))
            })
        }
        Text("Nothing is edited here. To show other accounts, change the settings file (your AI assistant can help), then check again.")
            .font(.system(size: 11.5)).foregroundColor(.secondary).padding(.horizontal, 4).fixedSize(horizontal: false, vertical: true)

        SectionTitle(text: "Files")
        Card {
            Divided(items: [
                AnyView(Row(title: "Settings file", subtitle: tildePath(model.settingsFile),
                            detail: "Names the accounts this app shows. The Mac installer creates it.",
                            trailing: AnyView(Button("Show in Finder") { model.reveal(model.settingsFile) }.pill()))),
                AnyView(Row(title: "Accounts file", subtitle: model.accountsFile.map(tildePath) ?? "Not known yet: the settings file names it",
                            detail: "The private file the Memoir clients on this Mac share. The credentials live there, never in this app.",
                            trailing: model.accountsFile.map { file in AnyView(Button("Show in Finder") { model.reveal(file) }.pill()) })),
            ])
        }

        SectionTitle(text: "This Mac")
        Card {
            Row(title: "Open at login", subtitle: "Starts Memoir Menu when you log in to this Mac",
                trailing: AnyView(Toggle("", isOn: Binding(get: { model.loginEnabled }, set: { _ in model.toggleLogin() }))
                    .toggleStyle(.switch).labelsHidden().controlSize(.small)))
        }
    }
}
