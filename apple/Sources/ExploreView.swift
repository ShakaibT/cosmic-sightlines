import SwiftUI

/// The eight distances, from Earth out to the edge, as a ruler you can tap or slide along.
struct Ruler: View {
    @Environment(AppModel.self) private var model
    @State private var dragged: Int?
    var body: some View {
        let levels = model.catalog.levels, on = dragged ?? model.scene.level
        VStack(spacing: 6) {
            HStack {
                Text(levels.first { $0.index == on }?.name ?? " ").foregroundStyle(Color.gold)
                Spacer()
                if let next = levels.first(where: { $0.index == on + 1 }) { Text("Next: \(next.name)").foregroundStyle(Color.soft) }
            }.font(.ui(13)).lineLimit(1)
            GeometryReader { g in
                let n = max(levels.count, 1), w = g.size.width / CGFloat(n)
                ZStack(alignment: .leading) {
                    Rectangle().fill(.white.opacity(0.3)).frame(height: 1)
                    HStack(spacing: 0) {
                        ForEach(levels) { l in
                            Capsule().fill(l.index == on ? Color.gold : .white.opacity(0.65)).frame(width: l.index == on ? 4 : 2, height: l.index == on ? 26 : 12).frame(width: w)
                        }
                    }
                }
                .frame(maxHeight: .infinity)
                .contentShape(.rect)
                .gesture(DragGesture(minimumDistance: 0)
                    .onChanged { dragged = min(n, max(1, Int($0.location.x / w) + 1)) }
                    .onEnded { _ in if let d = dragged { model.level(d); model.scene.level = d }; dragged = nil })
            }.frame(height: 44)
        }
        .sensoryFeedback(.selection, trigger: dragged)
        .accessibilityElement()
        .accessibilityLabel("Distance")
        .accessibilityValue(levels.first { $0.index == on }?.name ?? "")
        .accessibilityAdjustableAction { model.level(min(levels.count, max(1, on + ($0 == .increment ? 1 : -1)))) }
    }
}

struct Clock: View {
    @Environment(AppModel.self) private var model
    var wide = false
    var body: some View {
        HStack(spacing: 12) {
            Button { model.send("play", ["on": !model.scene.playing]); model.scene.playing.toggle() } label: {
                Image(systemName: model.scene.playing ? "pause.fill" : "play.fill").frame(width: 44, height: 44).background(.white.opacity(0.1), in: .circle).contentShape(.circle)
            }.buttonStyle(.plain).accessibilityLabel(model.scene.playing ? "Pause" : "Play")
            VStack(alignment: .leading, spacing: 1) {
                Text(model.scene.clockWords).font(.system(size: 14, design: .monospaced)).lineLimit(1).minimumScaleFactor(0.7)
                SpeedMenu()
            }
            Spacer(minLength: 0)
            Button("Now") { model.send("now") }.buttonStyle(LineButton(height: 38)).frame(width: 56).frame(minHeight: 44).contentShape(.rect)
        }
    }
}
/// How fast, and which way, time runs. Its own view, so that the moving clock beside it never rebuilds the open menu.
struct SpeedMenu: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        Menu {
            Picker("Speed", selection: Binding(get: { model.dials.rate }, set: { model.dials.rate = $0; model.send("rate", ["index": $0]) })) {
                ForEach(Array(model.catalog.rates.enumerated()), id: \.offset) { i, r in Text(r.capitalizedFirst).tag(i) }
            }.pickerStyle(.inline)
            Toggle("Run backward", isOn: Binding(get: { model.dials.back }, set: { model.dials.back = $0; model.send("direction", ["back": $0]) }))
            Toggle("Match speed to distance", isOn: Binding(get: { model.dials.autoRate }, set: { model.dials.autoRate = $0; model.send("autoRate", ["on": $0]) }))
            Button("Go to a date…", systemImage: "calendar") { model.choosingTime = true }
        } label: {
            HStack(spacing: 4) { if model.dials.back { Image(systemName: "backward.fill").font(.system(size: 9)) }; Text(rate); Image(systemName: "chevron.up.chevron.down").font(.system(size: 9)) }.font(.ui(13)).foregroundStyle(Color.soft).frame(minHeight: 24).contentShape(.rect)
        }.buttonStyle(.plain).menuIndicator(.hidden).fixedSize().accessibilityLabel("Speed of time, \(rate)")
    }
    private var rate: String { model.catalog.rates.indices.contains(model.dials.rate) ? model.catalog.rates[model.dials.rate].capitalizedFirst : "" }
}
extension String { var capitalizedFirst: String { prefix(1).uppercased() + dropFirst() } }

/// Where the view is. A tap says more about it.
struct SceneTitle: View {
    @Environment(AppModel.self) private var model
    var blurb = false
    var body: some View {
        let l = model.catalog.levels.first { $0.index == model.scene.level }
        // Near a body other than Earth the body is the better title than the distance it is seen from.
        let body = model.visited
        Button { model.openPanel("details") } label: { VStack(alignment: .leading, spacing: 2) {
            Text(model.scene.found ?? body ?? l?.name ?? "").font(.serif(34)).lineLimit(2).minimumScaleFactor(0.7).accessibilityAddTraits(.isHeader)
            HStack(spacing: 6) { Text(model.scene.looking ? "In the sky from Earth" : blurb ? l?.blurb ?? "" : model.scene.found != nil ? "Seen from \(model.scene.distance) away" : "\(model.scene.distance) away").multilineTextAlignment(.leading); Image(systemName: "info.circle").font(.system(size: 12)) }.font(.ui(14)).foregroundStyle(Color(white: 0.88))
        }.contentShape(.rect) }.buttonStyle(.plain).accessibilityHint("Shows details").opacity(["game", "lineup", "birthday", "measure"].contains(model.scene.panel ?? "") ? 0 : 1).shadow(color: .black.opacity(0.8), radius: 4)
    }
}

/// The explore controls for a panel beside or below the view.
struct ExplorePanel: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                HStack(alignment: .top) {
                    SceneTitle(blurb: true)
                    Spacer()
                    RoundButton("minus", "Zoom out") { model.send("zoom", ["factor": 2]) }
                    RoundButton("plus", "Zoom in") { model.send("zoom", ["factor": 0.5]) }
                }
                Ruler()
                Divider().overlay(.white.opacity(0.12))
                Clock()
                IdeaPill()
                Text("Roman’s first images").font(.ui(15, .semibold))
                ScrollView(.horizontal) {
                    HStack(spacing: 12) {
                        ForEach(model.catalog.pictures.filter { $0.telescope == "Roman" }) { p in
                            Button { model.open(p) } label: { Shot(address: p.thumb, size: 300).frame(width: 104, height: 92).clipShape(.rect(cornerRadius: 14)) }.buttonStyle(.plain).accessibilityLabel(p.title)
                        }
                    }
                }.scrollIndicators(.hidden)
            }.padding(24)
        }.scrollBounceBehavior(.basedOnSize)
    }
}

extension SceneState {
    /// "20 Dec 2026 05:02 UTC", or the count of years from 2000 when the clock is far from today.
    var clockWords: String {
        guard let ms, abs(ms) < 2e14 else { return Self.far(clock) }
        return Self.words.string(from: ms.date) + " UTC"
    }
    /// The web view counts far dates from the year 2000, "J2000 + 19.339 Myr": say that in words.
    private static func far(_ text: String) -> String {
        let p = text.split(separator: " ")
        guard p.count >= 4, p[0] == "J2000", let unit = ["kyr": "thousand", "Myr": "million", "Gyr": "billion"][String(p[3])] else { return text }
        return "\(p[2]) \(unit) years \(p[1] == "+" ? "ahead" : "ago")"
    }
    private static let words: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX"); f.timeZone = .gmt; f.dateFormat = "d MMM yyyy HH:mm"
        return f
    }()
}
