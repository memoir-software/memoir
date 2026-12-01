// The desktop window: a grey sidebar with coloured icon tiles in three groups,
// the traffic lights over it, and pages of white rounded cards on light grey.
// It only shows what the model read from the server and calls the model's
// actions. Follows light and dark.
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

    // "Memoir" and the server's version, from the first signed-in account's contract.
    var serverVersion: String? {
        // The contract's version can be null (a build from a commit); the monitor then names the commit.
        model.accounts.lazy.compactMap { a in
            model.states[a.name].flatMap { $0.contract?.version ?? ($0.monitor?["version"] as? String) }
        }.first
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
                    Image(systemName: model.accounts.isEmpty ? "person.crop.circle.badge.plus" : "person.crop.circle").font(.system(size: 12))
                    Text(signedIn).font(.system(size: 12)).lineLimit(1)
                }
                .foregroundColor(.secondary)
                .padding(.horizontal, 12)
                .frame(height: 28)
                .background(Capsule().fill(t.card).shadow(color: t.shadow, radius: 2, y: 0.5))
                .help(model.accounts.map { "\($0.label): \($0.endpoint)" }.joined(separator: "\n"))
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

    // "Personal · owner", "Personal, Team", or "Not signed in".
    var signedIn: String {
        let a = model.accounts
        if a.isEmpty { return "Not signed in" }
        if a.count == 1 { return a[0].label + (a[0].view == "owner" ? " · owner" : " · member") }
        return a.map(\.label).joined(separator: ", ")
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

// A card that sends the person to sign in when the app has no account yet.
struct SignInPrompt: View {
    @ObservedObject var nav: Navigation
    var body: some View {
        Card {
            Row(title: "Sign this app in to your memoir",
                subtitle: "Memoir Menu is a client of your Memoir server. Give it your account credential once in Settings; it keeps it in the Keychain.",
                leading: AnyView(IconTile(symbol: "person.crop.circle.badge.plus", tint: Page.status.tint, size: 28)),
                trailing: AnyView(Button("Sign in…") { nav.page = .settings }.pill(true)))
        }
    }
}

// Words for the monitor's requests and workers.
enum Work {
    static func saveLine(_ r: [String: Any]) -> String {
        let status = (r["status"] as? String ?? "").replacingOccurrences(of: "_", with: " ")
        let who = (r["submitter"] as? [String: Any]).flatMap { s in s["you"] as? Bool == true ? nil : s["name"] as? String }
        return "Save: \(clip(r["title"] as? String ?? "Untitled", 60))" + (status.isEmpty ? "" : " · \(status)") + (who.map { " · from \($0)" } ?? "")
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
        return ["memory": "Memory scribe", "issue": "Issue scribe", "reorganization": "Reorganization scribe", "reviewer": "Reviewer", "editor": "Editor", "report": "Report scribe"][role] ?? role.capitalized
    }

    static func workerLine(_ w: [String: Any]) -> String {
        let state = w["paused"] as? Bool == true ? "paused" : (w["state"] as? String ?? "working")
        let title = (w["title"] as? String).flatMap { $0.isEmpty ? nil : ": " + clip($0, 50) } ?? ""
        return "\(workerName(w))\(title) · \(state.replacingOccurrences(of: "_", with: " "))"
    }
}

// MARK: Home

struct ActivityItem: Identifiable {
    let id = UUID()
    var text: String
    var source: String
    var symbol: String
    var tint: Color
    var date: Date?
    var when: String
}

struct HomePage: View {
    @ObservedObject var model: MemoirModel
    @ObservedObject var nav: Navigation

    var body: some View {
        if model.accounts.isEmpty { SignInPrompt(nav: nav) }
        Card {
            Row(title: model.statusLine(), subtitle: model.checkedTitle(), dot: model.level(),
                trailing: AnyView(Button("Details") { nav.page = model.accounts.isEmpty || !model.setupComplete() ? .setup : .status }.pill()))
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
        if !model.accounts.isEmpty {
            SectionTitle(text: "Recent activity", action: ("See status", { nav.page = .status }))
            let items = recent()
            if items.isEmpty {
                Card { Row(title: "Nothing in progress", subtitle: model.lastCheck == nil ? "Checking…" : "No saves or scribe work in progress, and no local copy yet") }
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
    }

    // Only numbers the server or the local copy gave; each is left out when unknown.
    func stats() -> [(String, String)] {
        var s: [(String, String)] = []
        guard let first = model.accounts.first else { return s }
        if let p = model.copyPages(first.name) { s.append((p.formatted(), "Pages in \(first.label)")) }
        if model.lastCheck != nil {
            let w = model.writing()
            s.append(("\(w.saves)", w.saves == 1 ? "Save in progress" : "Saves in progress"))
            s.append(("\(w.scribes)", w.scribes == 1 ? "Scribe at work" : "Scribes at work"))
        }
        if let at = model.accounts.compactMap({ model.states[$0.name]?.lastAISession }).max() { s.append((relativeDate(at), "Last AI session")) }
        return s
    }

    // Work in progress first (saves, scribes), then the newest copy refreshes.
    func recent() -> [ActivityItem] {
        var now: [ActivityItem] = []
        var dated: [ActivityItem] = []
        let blue = Page.status.tint
        for a in model.accounts {
            guard let s = model.states[a.name], s.monitor != nil else { continue }
            for r in s.requests {
                let status = (r["status"] as? String ?? "").replacingOccurrences(of: "_", with: " ")
                now.append(ActivityItem(text: r["title"] as? String ?? "Untitled save", source: a.label, symbol: "square.and.pencil", tint: blue, date: nil, when: status.isEmpty ? "save in progress" : "save \(status)"))
            }
            for w in s.workers {
                now.append(ActivityItem(text: Work.workerLine(w), source: a.label, symbol: "pencil.and.outline", tint: blue, date: nil, when: "now"))
            }
            if let at = model.copyUpdated(a.name) {
                let pages = model.copyPages(a.name).map { " · \($0.formatted()) pages" } ?? ""
                dated.append(ActivityItem(text: "\(a.label) copy refreshed\(pages)", source: a.label, symbol: "books.vertical.fill", tint: Page.memoirs.tint, date: at, when: relative(at)))
            }
        }
        dated.sort { ($0.date ?? .distantPast) > ($1.date ?? .distantPast) }
        return Array((now + dated).prefix(6))
    }
}

// MARK: Status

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
                Button(model.checking ? "Checking…" : "Check now") { model.refreshActivity() }.pill(true).disabled(model.checking || model.accounts.isEmpty)
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 12)
        }
        if model.accounts.isEmpty { SignInPrompt(nav: nav) }
        ForEach(model.accounts) { a in
            SectionTitle(text: a.label)
            Card { Divided(items: rows(a)) }
        }
        SectionTitle(text: "How this works")
        Card { Divided(items: howItWorks()) }
    }

    // The client, the server, and what happens to a save.
    func howItWorks() -> [AnyView] {
        let hosts = Array(Set(model.accounts.map(model.host))).sorted().joined(separator: ", ")
        let version = model.accounts.lazy.compactMap { model.states[$0.name]?.contract?.version }.first
        func row(_ symbol: String, _ tint: Color, _ title: String, _ text: String) -> AnyView {
            AnyView(Row(title: title, subtitle: text, leading: AnyView(IconTile(symbol: symbol, tint: tint, size: 26)), subtitleLines: nil))
        }
        return [
            row("menubar.rectangle", Page.home.tint, "This app is a client",
                "Memoir Menu runs on this Mac. It signs in to your Memoir server with its own account credential and only reads what the server reports. It never sends saves, changes memory or restarts anything."),
            row("server.rack", Page.status.tint, "Your Memoir server",
                (hosts.isEmpty ? "Where your memoir lives." : "Where your memoir lives: \(hosts)" + (version.map { ", Memoir \($0)" } ?? "") + ".")
                + " Your AI hosts (Claude, Codex…) connect to it too: they read memory there and send it saves. Its processor and scribes do the writing, on the server, not on this Mac."),
            row("square.and.pencil", Color(red: 0.55, green: 0.35, blue: 0.95), "From a save to memory",
                "1. Your AI sends a save: something worth remembering from your conversation. 2. The processor hands it to a scribe, an AI worker that finds the pages it belongs in and writes it there. 3. Once written, it leaves In progress and you find it in your pages, usually within minutes."),
        ]
    }

    func rows(_ a: Account) -> [AnyView] {
        guard let s = model.states[a.name] else { return [AnyView(Row(title: "Checking…", subtitle: a.endpoint))] }
        var rows: [AnyView] = []
        let owner = (s.contract?.view ?? a.view) == "owner"
        let host = model.host(a)
        // 1. The memoir: which one, where, and how this app sees it.
        let now = model.summary(a)
        let seen = s.contract == nil ? "" : owner ? " Signed in as owner: you see every account's saves." : " Signed in as a member: you see only this account's saves."
        rows.append(AnyView(PartRow(part: "Memoir", value: s.memoirName ?? a.label,
                                    meaning: (now.prefix(1).uppercased() + now.dropFirst()) + ".",
                                    about: "The memoir this account reads, on the server \(host)" + (s.contract?.version.map { " (Memoir \($0))" } ?? "") + "." + seen,
                                    dot: model.level(a),
                                    below: owner ? AnyView(renameNote()) : nil)))
        guard s.monitor != nil else { return rows }
        // 2. The processor.
        let waiting = !(s.requests.isEmpty && s.workers.isEmpty)
        let pl: Level = s.processor == "running" ? .ok : s.processor == "stopped" ? (waiting ? .alert : .info) : .info
        var meaning: String
        switch s.processor {
        case "running": meaning = "It is up, so saves get handed to scribes as they arrive."
        case "stopped": meaning = waiting ? "The saves below wait; nothing is lost, and they are written once it runs again." : "Nothing is waiting. New saves will wait until it runs again."
        default: meaning = "The server does not report whether its processor runs. Saves being written are the sign that it works."
        }
        meaning += " " + healthMeaning(s.healthState)
        if s.healthState != "no_recorded_problem", let m = s.health["message"] as? String, !m.isEmpty { meaning += " Server says: " + clip(m, 220) }
        rows.append(AnyView(PartRow(part: "Processor", value: model.processorWord(s.processor) + " · " + model.healthLabel(s.healthState),
                                    meaning: meaning,
                                    about: "The server's background worker. It hands each save to a scribe and keeps their work moving. \"Running\" means the process is up, not that the AI service is answering.",
                                    dot: pl)))
        if let av = s.monitor?["availability"] as? [String: Any], let state = av["state"] as? String {
            rows.append(AnyView(PartRow(part: "Availability", value: state.replacingOccurrences(of: "_", with: " "),
                                        meaning: (av["message"] as? String).map { clip($0, 220) } ?? "The server limits this memoir for now.",
                                        about: "Whether the server lets this memoir work right now, for example while it is paused or updated.", dot: .warn)))
        }
        // 3. In progress: saves not yet written, and the scribes writing them.
        let stopped = s.processor == "stopped"
        let saveTasks = Set(s.requests.compactMap { ($0["task"] as? [String: Any])?["id"] as? String })
        let others = s.workers.filter { !saveTasks.contains($0["id"] as? String ?? "") }
        let n = s.requests.count, k = others.count
        let value = n + k == 0 ? "Nothing" : [n > 0 ? (n == 1 ? "1 save" : "\(n) saves") : nil, k > 0 ? (k == 1 ? "1 other task" : "\(k) other tasks") : nil].compactMap { $0 }.joined(separator: ", ")
        let inMeaning = n + k == 0 ? "Every save sent so far is written into pages."
            : stopped ? "Waiting for the processor to run again." : "On \(n == 1 ? "its" : "their") way into your pages: the quill moves while a scribe writes. Each save leaves this list once written."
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
        case "no_recorded_problem": return "No problem recorded."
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
                    Button(model.checking ? "Checking…" : "Check again") { model.refreshActivity() }.pill().disabled(model.checking || model.accounts.isEmpty)
                }
                Bar(fraction: progress.map { Double($0.done) / Double($0.total) } ?? 0, color: Color(nsColor: .systemGreen), height: 6)
                Text("The strict minimum for Memoir to work. Each step is detected from your server with this app's credential; there is nothing to tick.")
                    .font(.system(size: 11.5)).foregroundColor(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            .padding(16)
        }
        Card {
            Divided(items: SetupStep.allCases.map { AnyView(stepRow($0)) })
        }
    }

    func stepRow(_ step: SetupStep) -> some View {
        let state = model.stageState(step)
        let done = state?.done == true
        let needsSignIn = (step == .server || step == .signedIn) && !done
        let request = model.setupRequest(step)
        let facts = state?.facts ?? []
        return Row(title: "\(step.rawValue + 1). \(step.title)",
                   subtitle: state.map { $0.detail.prefix(1).uppercased() + $0.detail.dropFirst() } ?? "Checking…",
                   detail: step.help,
                   leading: done ? AnyView(CheckedSquare()) : AnyView(DashedSquare()),
                   trailing: needsSignIn ? AnyView(Button(model.accounts.isEmpty ? "Sign in…" : "Settings") { nav.page = .settings }.pill()) : nil,
                   below: facts.isEmpty && request == nil ? nil : AnyView(VStack(alignment: .leading, spacing: 4) {
                       if !facts.isEmpty {
                           Text(done ? "What was checked" : "What the app saw").font(.system(size: 11, weight: .semibold)).foregroundColor(.secondary)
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
            Card {
                HStack(alignment: .center, spacing: 12) {
                    IconTile(symbol: v == .orb ? "atom" : "map.fill",
                             tint: v == .orb ? Color(red: 0.55, green: 0.35, blue: 0.95) : Color(red: 0.10, green: 0.65, blue: 0.62), size: 34)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(v.title).font(.system(size: 13.5, weight: .semibold))
                        Text(v.text).font(.system(size: 11.5)).foregroundColor(.secondary).fixedSize(horizontal: false, vertical: true)
                    }
                    Spacer(minLength: 8)
                    Button("Open") { model.openViewer(v) }.pill(true).disabled(model.busy != nil || model.viewerProblem(v) != nil)
                }
                .padding(16)
                if let p = model.viewerProblem(v) {
                    Hairline()
                    VStack(alignment: .leading, spacing: 8) {
                        HStack(spacing: 6) {
                            Image(systemName: "exclamationmark.triangle.fill").foregroundColor(Level.warn.color).font(.system(size: 11))
                            Text(p.reason).font(.system(size: 12)).fixedSize(horizontal: false, vertical: true)
                            Spacer()
                            if model.accounts.isEmpty { Button("Settings") { nav.page = .settings }.pill() }
                        }
                        if let command = p.command {
                            HStack(spacing: 8) {
                                Text(command).font(.system(size: 11, design: .monospaced)).textSelection(.enabled).lineLimit(2)
                                    .padding(.horizontal, 8).padding(.vertical, 5)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .background(RoundedRectangle(cornerRadius: 6).fill(Color.primary.opacity(0.06)))
                                Button("Copy command") { model.copy(command) }.pill()
                            }
                            Text("Run it once in Terminal, then come back.").font(.system(size: 11)).foregroundColor(.secondary)
                        }
                    }
                    .padding(16)
                }
            }
        }
        Text("Orb and Atlas come from the Memoir repository and ship inside this app" + (model.viewerSource.map { " (commit \($0))" } ?? "") + ". They open with this app's sign-in: the app hands them a private connection file and deletes it once they have loaded it. They need Node 24 on this Mac.")
            .font(.system(size: 11.5)).foregroundColor(.secondary).padding(.horizontal, 4).padding(.top, 2)
            .fixedSize(horizontal: false, vertical: true)
    }
}

// MARK: Memoirs

struct MemoirsPage: View {
    @ObservedObject var model: MemoirModel
    @ObservedObject var nav: Navigation

    var body: some View {
        if model.accounts.isEmpty { SignInPrompt(nav: nav) }
        ForEach(model.accounts) { a in
            Card {
                HStack(alignment: .center, spacing: 12) {
                    IconTile(symbol: a.view == "owner" ? "person.fill" : "person.2.fill", tint: Page.status.tint, size: 34)
                    VStack(alignment: .leading, spacing: 3) {
                        HStack(spacing: 6) {
                            Text(a.label).font(.system(size: 13.5, weight: .semibold))
                            if let name = model.states[a.name]?.memoirName, name != a.label { Text(name).font(.system(size: 12)).foregroundColor(.secondary) }
                        }
                        Text("Obsidian copy: \(model.describe(a.name))").font(.system(size: 11.5)).foregroundColor(.secondary)
                    }
                    Spacer(minLength: 8)
                }
                .padding(.horizontal, 16)
                .padding(.top, 14)
                .padding(.bottom, 10)
                Hairline()
                Row(title: "Local copy", subtitle: tildePath(model.vaultPath(a)),
                    detail: "Refreshed from Memoir each time you open it; local Obsidian edits are kept unless you confirm.",
                    trailing: AnyView(Button("Show in Finder") { model.reveal(model.vaultPath(a)) }.pill()))
                HStack(spacing: 8) {
                    Spacer()
                    Button("Complete export…") { model.exportOne(a) }.pill().disabled(model.busy != nil)
                        .help("Full memoir with page history and every source, into \(tildePath(model.copiesRoot))/.exports")
                    Button("Refresh and open in Obsidian") { model.openVault(a) }.pill(true).disabled(model.busy != nil)
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 12)
            }
        }
        if !model.accounts.isEmpty {
            Card {
                Row(title: "Complete exports", subtitle: "With history and sources, in \(tildePath(model.copiesRoot))/.exports",
                    trailing: AnyView(Button("Show in Finder") { model.showExports() }.pill()))
            }
        }
    }
}

// MARK: Settings

struct SettingsPage: View {
    @ObservedObject var model: MemoirModel
    @State var name = ""
    @State var label = ""
    @State var endpoint = ""
    @State var token = ""
    @State var error: String? = nil
    @State var signingIn = false

    var body: some View {
        SectionTitle(text: "Accounts")
        Card {
            if model.accounts.isEmpty { Row(title: "Not signed in", subtitle: "Add your account below.") }
            Divided(items: model.accounts.map { a in
                AnyView(Row(title: a.label,
                            subtitle: tildePath(a.endpoint),
                            detail: (a.view == "owner" ? "Owner credential" : a.view == "external" ? "Member credential" : "Credential") + " in the Keychain" + (a.identity.map { " · memoir \(clip($0, 24))" } ?? ""),
                            dot: model.states[a.name].map { _ in model.level(a) },
                            trailing: AnyView(Button("Sign Out") { model.signOut(a) }.pill())))
            })
        }

        SectionTitle(text: model.accounts.isEmpty ? "Sign in" : "Add or replace an account")
        Card {
            VStack(alignment: .leading, spacing: 10) {
                Text("Use your owner credential: the app then shows your whole memoir. Your server's administrator hands it out once, as a connection file (connection.json). A member credential works too, but shows only that account's own activity.")
                    .font(.system(size: 11.5)).foregroundColor(.secondary).fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 8) {
                    field("Name", "personal", $name).frame(width: 120)
                    field("Label", "Personal", $label).frame(width: 140)
                }
                field("Command address", "https://memoir.example/v1/commands", $endpoint)
                VStack(alignment: .leading, spacing: 3) {
                    Text("Account credential").font(.system(size: 11)).foregroundColor(.secondary)
                    SecureField("Paste the token", text: $token).textFieldStyle(.roundedBorder).font(.system(size: 12))
                }
                if let error {
                    HStack(alignment: .top, spacing: 6) {
                        Image(systemName: "exclamationmark.triangle.fill").foregroundColor(Level.warn.color).font(.system(size: 11))
                        Text(error).font(.system(size: 11.5)).foregroundColor(.secondary).fixedSize(horizontal: false, vertical: true)
                    }
                }
                HStack(spacing: 8) {
                    Button("Import connection file…") { importFile() }.pill()
                    Spacer()
                    Button(signingIn ? "Checking…" : "Sign In") { submit() }.pill(true)
                        .disabled(signingIn || name.isEmpty || endpoint.isEmpty || token.isEmpty)
                }
                Text("The app checks the credential with the server's contract before keeping it, stores it only in your Keychain, and sends it only to that address.")
                    .font(.system(size: 11)).foregroundColor(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            .padding(16)
        }

        SectionTitle(text: "This Mac")
        Card {
            Divided(items: [
                AnyView(Row(title: "Open at login", subtitle: "Starts Memoir Menu when you log in to this Mac",
                            trailing: AnyView(Toggle("", isOn: Binding(get: { model.loginEnabled }, set: { _ in model.toggleLogin() }))
                                .toggleStyle(.switch).labelsHidden().controlSize(.small)))),
                AnyView(Row(title: "Local copies", subtitle: tildePath(model.copiesRoot),
                            detail: "Obsidian copies of each memoir, one folder per account label.",
                            trailing: AnyView(Button("Show in Finder") { model.reveal(model.copiesRoot) }.pill()))),
                AnyView(Row(title: "App folder", subtitle: tildePath(menuStateDir),
                            detail: "Sign-in records without secrets and viewer caches.",
                            trailing: AnyView(Button("Show in Finder") { model.reveal(menuStateDir) }.pill()))),
            ])
        }
    }

    func field(_ title: String, _ prompt: String, _ text: Binding<String>) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(title).font(.system(size: 11)).foregroundColor(.secondary)
            TextField(prompt, text: text).textFieldStyle(.roundedBorder).font(.system(size: 12))
        }
    }

    func submit() {
        signingIn = true
        error = nil
        Task { @MainActor in
            let e = await model.signIn(name: name, label: label, endpoint: endpoint, token: token)
            signingIn = false
            error = e
            if e == nil { name = ""; label = ""; endpoint = ""; token = "" }
        }
    }

    // Fills the form from a connection file; the person still presses Sign In.
    func importFile() {
        let panel = NSOpenPanel()
        panel.message = "Choose the connection file (connection.json) for your Memoir account."
        panel.allowedContentTypes = [.json]
        panel.allowsMultipleSelection = false
        presentOpenPanel(panel) { url in
            guard let data = try? Data(contentsOf: url) else {
                error = "That file could not be read."
                return
            }
            guard let first = Accounts.parseConnectionFile(data).first else {
                error = "That file has no account connection (endpoint and token)."
                return
            }
            name = first.name
            if label.isEmpty { label = first.name.prefix(1).uppercased() + first.name.dropFirst() }
            endpoint = first.endpoint
            token = first.token
            error = nil
        }
    }
}
