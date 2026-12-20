import SwiftUI
#if os(iOS)
import UIKit
#endif

/// The ways of looking that take the view over for themselves.
enum Way: String, CaseIterable, Identifiable {
    case skymap, lineup, measure, birthday, game
    var id: String { rawValue }
    var name: String {
        switch self {
        case .skymap: "Sky map"
        case .lineup: "Size line-up"
        case .measure: "Measure"
        case .birthday: "Your birthday sky"
        case .game: "Daily game"
        }
    }
    var icon: String {
        switch self {
        case .skymap: "map"
        case .lineup: "circle.grid.2x1"
        case .measure: "ruler"
        case .birthday: "gift"
        case .game: "puzzlepiece"
        }
    }
}

/// The buttons at the top right of every view: home, everything else, and the clear view.
struct TopButtons: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        HStack(spacing: 10) {
            #if os(macOS)
            RoundButton("minus", "Farther") { model.send("zoom", ["factor": 1 / 0.7]) }
            RoundButton("plus", "Closer") { model.send("zoom", ["factor": 0.7]) }
            #endif
            RoundButton("house", "Back to the opening view of Earth") { model.home() }
            MoreMenu()
            #if os(macOS)
            RoundButton("eye.slash", "Clear view: hide everything but the sky") { model.setBare(true) }
            RoundButton("arrow.up.left.and.arrow.down.right", "Full screen") { NSApp.keyWindow?.toggleFullScreen(nil) }
            #else
            BareButton()
            #endif
        }
    }
}

/// Everything the website offers that is not on a tab.
struct MoreMenu: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        Menu {
            Section {
                item("Places to go", "globe.americas") { model.openPanel("explore") }
                item("Details", "info.circle") { model.openPanel("details") }
                Menu {
                    ForEach(model.catalog.switches) { s in
                        Toggle(s.name, isOn: Binding(get: { model.dials.layers.contains(s.key) }, set: { model.send("layer", ["key": s.key, "on": $0]) }))
                    }
                    Toggle("Scale bar", isOn: Binding(get: { model.dials.scale }, set: { model.send("scale", ["on": $0]) }))
                    Divider()
                    item("All layers and motions", "square.3.layers.3d") { model.openPanel("layers") }
                    Toggle("Show drawing speed", isOn: Binding(get: { model.showSpeed }, set: { model.showSpeed = $0 }))
                } label: { Label("Layers", systemImage: "square.3.layers.3d") }
                #if os(iOS)
                Menu { ForEach(Way.allCases) { w in item(w.name, w.icon) { model.openPanel(w.rawValue) } } } label: { Label("Ways to look", systemImage: "binoculars") }
                #endif
            }
            Section {
                item("Picture or video", "camera") { model.openPanel("capture") }
                item(Self.linkName, "link") { model.shareLink() }
                item("Date and time", "calendar.badge.clock") { model.choosingTime = true }
            }
            Section {
                item("Settings", "slider.horizontal.3") { model.openPanel("settings") }
                item("Welcome", "hand.wave") { model.openPanel("welcome") }
                item("About", "questionmark.circle") { model.openPanel("about") }
            }
        } label: { RoundIcon("ellipsis") }
            .buttonStyle(.plain).menuIndicator(.hidden).menuOrder(.fixed).accessibilityLabel("More").help("Places, layers, pictures and video, settings")
    }
    #if os(macOS)
    static let linkName = "Copy a link"
    #else
    static let linkName = "Share a link"
    #endif
    private func item(_ name: String, _ icon: String, _ go: @escaping () -> Void) -> some View { Button(action: go) { Label(name, systemImage: icon) } }
}

/// Go to any date, run time backward, or follow Roman's flight.
struct TimeSheet: View {
    @Environment(AppModel.self) private var model
    @State private var day = Date.now
    @State private var flown = 0.0
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                HStack { Text("Date and time").font(.serif(26)); Spacer(); RoundButton("xmark", "Close") { model.choosingTime = false } }
                Text(model.scene.clockWords).font(.system(size: 14, design: .monospaced)).foregroundStyle(Color.soft)
                DatePicker("Date, UTC", selection: $day).environment(\.timeZone, .gmt)
                Button("Go to this date") { model.send("time", ["ms": day.timeIntervalSince1970 * 1000]) }.buttonStyle(GoldButton())
                Toggle("Run time backward", isOn: Binding(get: { model.dials.back }, set: { model.dials.back = $0; model.send("direction", ["back": $0]) }))
                Toggle("Match the speed to the distance", isOn: Binding(get: { model.dials.autoRate }, set: { model.dials.autoRate = $0; model.send("autoRate", ["on": $0]) }))
                if let f = model.scene.flight, f.count == 2, f[1] > f[0] {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Roman’s published flight").font(.ui(15, .semibold))
                        Slider(value: $flown, in: f[0]...f[1]) { Text("Roman’s flight") } onEditingChanged: { if $0 { model.send("play", ["on": false]) } }
                            .labelsHidden().onChange(of: flown) { was, now in if was != 0 { model.send("time", ["ms": now]) } }
                        HStack { Text(Self.date(f[0])); Spacer(); Text(Self.date(f[1])) }.font(.ui(13)).foregroundStyle(Color.soft)
                    }.onAppear { flown = min(f[1], max(f[0], model.scene.ms ?? f[0])) }
                }
            }.font(.ui(15)).tint(Color.gold).padding(24)
        }
        .scrollBounceBehavior(.basedOnSize)
        .onAppear { if let ms = model.scene.ms, abs(ms) < 2e14 { day = ms.date } }
    }
    private static func date(_ ms: Double) -> String { var s = Date.FormatStyle(date: .abbreviated, time: .omitted); s.timeZone = .gmt; return ms.date.formatted(s) }
}

/// A word about something just done, gone after a few seconds.
struct Note: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        if let n = model.note {
            Text(n).font(.ui(14, .medium)).padding(.horizontal, 18).frame(minHeight: 40).glass(20, dark: 0.85).transition(.opacity)
                .task(id: n) { try? await Task.sleep(for: .seconds(3)); withAnimation { model.note = nil } }
        }
    }
}

/// A finished picture or clip, or a link, on its way out of the app.
struct Outgoing: Identifiable { let id = UUID(); var items: [Any] }
#if os(iOS)
struct ShareSheet: UIViewControllerRepresentable {
    var items: [Any]
    func makeUIViewController(context: Context) -> UIActivityViewController { UIActivityViewController(activityItems: items, applicationActivities: nil) }
    func updateUIViewController(_ c: UIActivityViewController, context: Context) {}
}
#endif
