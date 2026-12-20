import SwiftUI

struct MoonView: View {
    var moon: Tonight.Moon
    /// South of the equator the Moon is seen the other way up.
    var flipped = false
    var body: some View {
        Image("moon-full").resizable().scaledToFit()
            .overlay {
                Canvas { c, size in
                    let r = min(size.width, size.height) / 2, side: CGFloat = moon.waxing ? -1 : 1
                    let edge = side * -r * (1 - 2 * moon.lit)
                    var p = Path()
                    for i in 0...60 { let a = Double(i) / 60 * .pi; p.addPoint(CGPoint(x: r + side * r * sin(a), y: r - r * cos(a)), first: i == 0) }
                    for i in (0...60).reversed() { let a = Double(i) / 60 * .pi; p.addPoint(CGPoint(x: r + edge * sin(a), y: r - r * cos(a)), first: false) }
                    c.addFilter(.blur(radius: r / 28))
                    c.fill(p, with: .color(Color.night.opacity(0.9)))
                }.clipShape(.circle)
            }
            .rotationEffect(flipped ? .degrees(180) : .zero)
            .accessibilityLabel("\(moon.name), \(Int((moon.lit * 100).rounded())) percent lit")
    }
}
private extension Path {
    mutating func addPoint(_ p: CGPoint, first: Bool) { if first { move(to: p) } else { addLine(to: p) } }
}

private let clockTime = Date.FormatStyle(date: .omitted, time: .shortened)

/// When the Moon and planets are up between sunset and sunrise, as bars along the night.
struct NightChart: View {
    var tonight: Tonight
    var row: CGFloat = 28
    private static let tint: [String: Color] = ["Moon": Color(white: 0.94), "Mercury": Color(red: 0.75, green: 0.72, blue: 0.68), "Venus": Color(red: 0.81, green: 0.88, blue: 1), "Mars": Color(red: 0.95, green: 0.57, blue: 0.44), "Jupiter": Color(red: 0.89, green: 0.71, blue: 0.56), "Saturn": Color(red: 0.91, green: 0.83, blue: 0.63)]
    @ScaledMetric private var left = 64.0
    @ScaledMetric private var right = 104.0
    var body: some View {
        TimelineView(.everyMinute) { time in
            let now = at(time.date.timeIntervalSince1970 * 1000), showNow = (0...1).contains(now)
            VStack(spacing: 4) {
                VStack(spacing: 0) {
                    ForEach(tonight.bodies) { b in
                        HStack(spacing: 0) {
                            Text(b.name).frame(width: left, alignment: .leading)
                            GeometryReader { g in
                                ForEach(Array(b.up.enumerated()), id: \.offset) { _, s in
                                    Capsule().fill(Self.tint[b.name] ?? .white).frame(width: max(3, (at(s.end) - at(s.start)) * g.size.width), height: 6).offset(x: at(s.start) * g.size.width, y: (row - 6) / 2)
                                }
                            }
                            Text(words(b)).font(.ui(12)).foregroundStyle(Color.soft).frame(width: right, alignment: .trailing)
                        }.font(.ui(13)).lineLimit(1).minimumScaleFactor(0.8).frame(height: row)
                            .accessibilityElement().accessibilityLabel("\(b.name), \(words(b))")
                    }
                }
                .background {
                    GeometryReader { g in
                        let w = g.size.width - left - right
                        let dark = tonight.usual ? at(tonight.dark ?? tonight.end) : 0, dawn = tonight.usual ? at(tonight.dawn ?? tonight.end) : 1
                        RoundedRectangle(cornerRadius: 6).fill(.white.opacity(0.05)).frame(width: w).offset(x: left)
                        Rectangle().fill(Color(red: 0.47, green: 0.63, blue: 0.9).opacity(0.18)).frame(width: w * dark).offset(x: left)
                        Rectangle().fill(Color(red: 0.47, green: 0.63, blue: 0.9).opacity(0.18)).frame(width: w * (1 - max(dark, dawn))).offset(x: left + w * max(dark, dawn))
                    }
                }
                .overlay {
                    if showNow {
                        GeometryReader { g in
                            Rectangle().fill(Color.gold).frame(width: 2).offset(x: left + (g.size.width - left - right) * now - 1)
                        }.allowsHitTesting(false)
                    }
                }
                HStack {
                    Text(tonight.usual ? "Sunset \(tonight.start.date.formatted(clockTime))" : "Now")
                    Spacer()
                    Text(tonight.usual ? "Sunrise \(tonight.end.date.formatted(clockTime))" : "In 24 hours")
                }.font(.ui(11)).foregroundStyle(Color.soft)
                    .overlay {
                        // Under its line, unless that would run into the times at either end.
                        if tonight.usual, (0.15...0.9).contains(now) {
                            GeometryReader { g in
                                Text("Now").font(.ui(11)).foregroundStyle(Color.gold).fixedSize().position(x: left + (g.size.width - left - right) * now, y: g.size.height / 2)
                            }
                        }
                    }
            }
        }
    }
    private func at(_ ms: Double) -> Double { (ms - tonight.start) / (tonight.end - tonight.start) }
    private func words(_ b: Tonight.Body) -> String {
        if b.up.isEmpty { return "not up" }
        if let r = b.rise, b.up.first?.start != tonight.start { return "rises \(r.date.formatted(clockTime))" }
        if let s = b.set { return "sets \(s.date.formatted(clockTime))" }
        return "all night"
    }
}

struct PlaceChooser: View {
    @Environment(AppModel.self) private var model
    @State private var text = ""
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Button("Use my location") { model.locate() }.buttonStyle(GoldButton())
            SearchField(text: $text, prompt: "City, or latitude, longitude")
                .onChange(of: text) { model.placeNote = ""; model.search(text) }
                .onSubmit { if let c = model.cities.first { pick(c) } }
            if !model.placeNote.isEmpty { Text(model.placeNote).font(.ui(13)).foregroundStyle(Color.gold) }
            ForEach(model.cities, id: \.self) { c in
                Button { pick(c) } label: { HStack { Text(c.name); Text(c.country).foregroundStyle(Color.soft); Spacer() }.font(.ui(16)).frame(height: 44).contentShape(.rect) }.buttonStyle(.plain)
            }
            if text.count > 1, model.cities.isEmpty { Text("No city of that name in the built-in list. Try a larger city nearby.").font(.ui(13)).foregroundStyle(Color.soft) }
            Text("Your place stays on this device. Cities come from a list inside the app.").font(.ui(12)).foregroundStyle(Color.soft)
        }
    }
    private func pick(_ c: City) { model.choose(Place(name: c.country.isEmpty ? c.name : "\(c.name), \(c.country)", lat: c.lat, lon: c.lon)) }
}

struct TonightHeader: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        @Bindable var model = model
        HStack(alignment: .top) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Tonight").font(.serif(34)).accessibilityAddTraits(.isHeader)
                if let p = model.place { Text("\(p.name), \((model.tonight?.start.date ?? .now).formatted(.dateTime.day().month(.wide)))").font(.ui(14)).foregroundStyle(Color(white: 0.88)) }
            }
            Spacer()
            if model.place != nil { RoundButton("location", "Change place") { model.choosingPlace = true } }
        }
    }
}

struct MoonCard: View {
    var tonight: Tonight, south: Bool
    var body: some View {
        HStack(spacing: 14) {
            MoonView(moon: tonight.moon, flipped: south).frame(width: 64)
            VStack(alignment: .leading, spacing: 2) {
                Text(tonight.moon.name).font(.serif(20))
                Text("\(Int((tonight.moon.lit * 100).rounded()))% lit. Full Moon \(tonight.moon.full.date.formatted(.dateTime.day().month(.wide))).").font(.ui(13)).foregroundStyle(Color.soft)
            }
            Spacer(minLength: 0)
        }
    }
}

struct EclipseList: View {
    @Environment(AppModel.self) private var model
    var tonight: Tonight
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("Coming eclipses").font(.ui(15, .semibold)).padding(.bottom, 8)
            ForEach(tonight.eclipses) { e in
                Divider().overlay(.white.opacity(0.12))
                HStack(spacing: 4) {
                    Button { model.leaveStage(); model.tab = .explore; model.send("eclipse", ["type": e.type, "ms": e.peak]) } label: {
                        VStack(alignment: .leading, spacing: 1) {
                            Text(e.title).font(.ui(14, .medium))
                            Text("\(e.peak.date.formatted(.dateTime.day().month(.abbreviated).year())), \(where_(e))").font(.ui(12)).foregroundStyle(Color.soft)
                        }.frame(maxWidth: .infinity, minHeight: 50, alignment: .leading).contentShape(.rect)
                    }.buttonStyle(.plain).accessibilityHint("Shows it from space")
                    let on = model.reminded.contains(e.peak)
                    Button { Task { await model.remind(e) } } label: { Image(systemName: on ? "bell.fill" : "bell").foregroundStyle(on ? Color.gold : .white).frame(width: 44, height: 44).contentShape(.rect) }
                        .buttonStyle(.plain).accessibilityLabel(on ? "Remove reminder" : "Remind me the day before").help(on ? "Remove reminder" : "Remind me the day before")
                }
            }
            if !model.reminderNote.isEmpty { Text(model.reminderNote).font(.ui(12)).foregroundStyle(Color.gold).padding(.top, 8) }
        }
    }
    private func where_(_ e: Tonight.Eclipse) -> String {
        if e.here { return "visible from your place" }
        guard let lat = e.lat, let lon = e.lon else { return "not visible from your place" }
        return "deepest at \(Int(abs(lat).rounded()))°\(lat < 0 ? "S" : "N") \(Int(abs(lon).rounded()))°\(lon < 0 ? "W" : "E")"
    }
}

/// Which way the night sky faces, and steering by pointing the phone.
struct FaceControl: View {
    @Environment(AppModel.self) private var model
    static let ways: [(String, String, Double, Double)] = [("N", "north", 30, 0), ("E", "east", 30, 90), ("S", "south", 30, 180), ("W", "west", 30, 270), ("Up", "straight up", 89, 180)]
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 6) {
                ForEach(Self.ways, id: \.0) { w in
                    Button(w.0) { model.point(false); model.send("face", ["alt": w.2, "az": w.3]) }.buttonStyle(LineButton(height: 44)).accessibilityLabel("Face \(w.1)")
                }
            }
            if model.canPoint {
                Toggle("Follow where I point my phone", isOn: Binding(get: { model.pointing }, set: { model.point($0) })).font(.ui(15)).tint(Color.gold).frame(minHeight: 44)
            }
        }
    }
}
extension SceneState.Night {
    var facing: String {
        if alt > 75 { return "Straight up" }
        return ["North", "Northeast", "East", "Southeast", "South", "Southwest", "West", "Northwest"][Int((az / 45).rounded()) % 8]
    }
    var height: String { alt < 0 ? "below the horizon" : "\(Int(alt.rounded()))° up" }
}

struct TonightView: View {
    @Environment(AppModel.self) private var model
    /// The sky is already on show beside this panel.
    var beside = false
    /// With the controls that turn the sky, where nothing else offers them.
    var faces = true
    var bottom: CGFloat = 0
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                TonightHeader()
                if model.place == nil {
                    Text("See what is up above you, and stand under it.").font(.ui(16)).foregroundStyle(Color(white: 0.88))
                    PlaceChooser()
                } else if let t = model.tonight {
                    if beside, !faces { EmptyView() }
                    else if beside, let n = model.scene.night {
                        Text("\(n.facing), \(n.height)").font(.ui(15, .medium))
                        FaceControl()
                    } else { Button("Look up") { model.lookUp() }.buttonStyle(GoldButton()) }
                    VStack(alignment: .leading, spacing: 10) { Text("What’s up, and when").font(.ui(15, .semibold)); NightChart(tonight: t) }.padding(16).card()
                    if model.place?.here != true { Text("Times are in this device’s time zone.").font(.ui(12)).foregroundStyle(Color.soft) }
                    MoonCard(tonight: t, south: (model.place?.lat ?? 0) < 0).padding(16).card()
                    EclipseList(tonight: t).padding(16).card()
                } else { ProgressView().frame(maxWidth: .infinity).padding(40) }
            }.padding(20).padding(.bottom, bottom)
        }
    }
}
