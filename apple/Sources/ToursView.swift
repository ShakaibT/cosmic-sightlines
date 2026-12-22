import SwiftUI

extension Catalog.Tour {
    /// A picture that stands for the tour: renders made for the design, or the picture the tour is about.
    var art: String? { ["journey", "powers", "motions", "why-l2", "roman-day", "scale", "wavelengths"].contains(id) ? "tour-\(id)" : nil }
}
extension Catalog {
    /// A few of the tours of single pictures, a different few each day; every picture's own tour starts from its card.
    func pictureTours(_ n: Int) -> [Tour] {
        let all = tours.filter(\.ofPicture)
        guard all.count > n else { return all }
        let day = Int(Date.now.timeIntervalSince1970 / 86_400)
        return (0..<n).map { all[(day * n + $0 * (all.count / n)) % all.count] }
    }
}
/// The heading over the few picture tours on show.
struct PictureToursNote: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text("One picture at a time").font(.ui(15, .semibold))
            Text("Every picture has a tour of its own: \(model.catalog.tours.count { $0.ofPicture }) in all. Open any picture and choose Guided tour. Here are a few for today.").font(.ui(13)).foregroundStyle(Color.soft).fixedSize(horizontal: false, vertical: true)
        }
    }
}
struct TourArt: View {
    var tour: Catalog.Tour
    var size: CGFloat = 400
    var body: some View {
        if let art = tour.art { Color.clear.overlay { Image(art).resizable().scaledToFill() }.clipped() } else { Shot(address: tour.thumb, size: size) }
    }
}

struct ToursView: View {
    @Environment(AppModel.self) private var model
    /// A plain list, for a narrow panel where a tour plays beside it.
    var list = false
    var bottom: CGFloat = 0
    var body: some View {
        let tours = model.catalog.tours.filter { !$0.ofPicture }.sorted { a, _ in a.id == "journey" }
        let first = tours.first { $0.id == "journey" }
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 8) {
                Text("Tours").font(.serif(34)).accessibilityAddTraits(.isHeader).padding(.bottom, 8)
                if !list, let first {
                    Button { model.start(first) } label: {
                        TourArt(tour: first).frame(height: 230)
                            .overlay(alignment: .bottom) {
                                HStack(alignment: .bottom) {
                                    VStack(alignment: .leading, spacing: 3) { Text(first.title).font(.serif(25)); Text("Follow it out past the Moon. \(first.steps.count) steps.").font(.ui(13)).foregroundStyle(Color(white: 0.88)) }
                                    Spacer()
                                    Image(systemName: "play.fill").font(.system(size: 18)).foregroundStyle(Color.ink).frame(width: 48, height: 48).background(Color.gold, in: .circle)
                                }.multilineTextAlignment(.leading).padding(16).background(LinearGradient(colors: [.clear, .night.opacity(0.92)], startPoint: .top, endPoint: .bottom))
                            }.clipShape(.rect(cornerRadius: 22))
                    }.buttonStyle(.plain).padding(.bottom, 6)
                }
                ForEach(tours.filter { list || $0.id != first?.id }) { row($0) }
                PlayAll().padding(.top, 10)
                PictureToursNote().padding(.top, 14)
                ForEach(model.catalog.pictureTours(6)) { row($0) }
            }.padding(20).padding(.bottom, bottom)
        }
    }
    private func row(_ t: Catalog.Tour) -> some View {
        let on = model.stage == .tour && model.scene.tour?.id == t.id
        return Button { model.start(t) } label: {
            HStack(spacing: 14) {
                TourArt(tour: t).frame(width: 84, height: 54).clipShape(.rect(cornerRadius: 12))
                VStack(alignment: .leading, spacing: 1) { Text(t.title).font(.serif(17)).multilineTextAlignment(.leading); Text("\(t.steps.count) steps").font(.ui(13)).foregroundStyle(Color.soft) }
                Spacer(minLength: 0)
            }.padding(8).background(on ? .white.opacity(0.1) : .clear, in: .rect(cornerRadius: 18)).contentShape(.rect)
        }.buttonStyle(.plain).padding(.horizontal, -8).accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// Tours on a large screen: a gallery with room for what each one is about.
struct ToursGallery: View {
    @Environment(AppModel.self) private var model
    var bottom: CGFloat = 0
    var body: some View {
        let tours = model.catalog.tours.filter { !$0.ofPicture }.sorted { a, _ in a.id == "journey" }
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                Text("Tours").font(.serif(34)).accessibilityAddTraits(.isHeader)
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 250), spacing: 20, alignment: .top)], alignment: .leading, spacing: 24) {
                    ForEach(tours) { t in
                        Button { model.start(t) } label: {
                            VStack(alignment: .leading, spacing: 3) {
                                TourArt(tour: t).frame(height: 168).clipShape(.rect(cornerRadius: 16))
                                Text(t.title).font(.serif(18)).padding(.top, 7)
                                Text("\(t.blurb) \(t.steps.count) steps.").font(.ui(13)).foregroundStyle(Color.soft)
                            }.multilineTextAlignment(.leading).contentShape(.rect)
                        }.buttonStyle(.plain)
                    }
                }
                PlayAll().frame(maxWidth: 420)
                PictureToursNote().frame(maxWidth: 520, alignment: .leading)
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 160), spacing: 16, alignment: .top)], alignment: .leading, spacing: 16) {
                    ForEach(model.catalog.pictureTours(8)) { t in
                        Button { model.start(t) } label: {
                            VStack(alignment: .leading, spacing: 8) { Shot(address: t.thumb).frame(height: 112).clipShape(.rect(cornerRadius: 14)); Text(t.title).font(.ui(13)) }.contentShape(.rect)
                        }.buttonStyle(.plain)
                    }
                }
            }.padding(24).padding(.bottom, bottom)
        }
    }
}

/// Every tour in turn until stopped: for a classroom or a screen on a wall.
struct PlayAll: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        Button { model.send("allTours"); model.tab = .tours } label: { Label("Play every tour on a loop", systemImage: "repeat") }.buttonStyle(LineButton())
    }
}

struct TourCard: View {
    @Environment(AppModel.self) private var model
    /// The Mac has room to name every step.
    var steps = false
    var body: some View {
        if let t = model.scene.tour {
            VStack(alignment: .leading, spacing: 12) {
                if steps, let names = model.catalog.tours.first(where: { $0.id == t.id })?.steps {
                    Text(t.title).font(.ui(13)).foregroundStyle(Color.soft)
                    VStack(alignment: .leading, spacing: 0) {
                        ForEach(Array(names.enumerated()), id: \.offset) { i, n in
                            Button { model.send("tourStep", ["by": i - t.step]) } label: {
                                HStack(spacing: 12) { Capsule().frame(width: i == t.step ? 16 : 8, height: 2); Text(n).font(.ui(14)).lineLimit(1); Spacer(minLength: 0) }
                                    .foregroundStyle(i == t.step ? Color.gold : i < t.step ? .white : Color.soft).frame(height: 32).contentShape(.rect)
                            }.buttonStyle(.plain).accessibilityAddTraits(i == t.step ? .isSelected : [])
                        }
                    }
                    Divider().overlay(.white.opacity(0.14))
                } else {
                    HStack(spacing: 5) { ForEach(0..<t.count, id: \.self) { Capsule().fill($0 <= t.step ? Color.gold : .white.opacity(0.25)).frame(height: 4) } }
                        .accessibilityElement().accessibilityLabel("Step \(t.step + 1) of \(t.count)")
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(t.name).font(.serif(26)).accessibilityAddTraits(.isHeader)
                    Text(model.scene.clockWords).font(.system(size: 12, design: .monospaced)).foregroundStyle(Color.soft)
                }
                Text(t.text).font(.ui(15)).lineSpacing(3).foregroundStyle(Color(white: 0.89)).fixedSize(horizontal: false, vertical: true)
                if !t.next.isEmpty {
                    VStack(alignment: .leading, spacing: 0) {
                        Text("Next").font(.ui(12, .semibold)).foregroundStyle(Color.soft)
                        ForEach(t.next) { i in
                            Button { model.run(i.id) } label: {
                                HStack(spacing: 10) { Image(systemName: i.icon).foregroundStyle(Color.gold).frame(width: 20); Text(i.title).font(.ui(15)).multilineTextAlignment(.leading); Spacer(minLength: 0); Image(systemName: "chevron.right").font(.system(size: 12)).foregroundStyle(Color.soft) }.frame(minHeight: 44).contentShape(.rect)
                            }.buttonStyle(.plain)
                        }
                    }
                }
                HStack(spacing: 10) {
                    side("chevron.left", "Previous step") { model.send("tourStep", ["by": -1]) }.disabled(t.step == 0).opacity(t.step == 0 ? 0.4 : 1)
                    side(model.scene.playing ? "pause.fill" : "play.fill", model.scene.playing ? "Pause" : "Play") { model.send("play", ["on": !model.scene.playing]) }
                    side("arrow.counterclockwise", "Play this step again") { model.send("tourStep", ["by": 0]) }
                    if t.step + 1 < t.count { Button("Next step") { model.send("tourStep", ["by": 1]) }.buttonStyle(GoldButton()) }
                    else { Button("Finish") { model.leaveStage() }.buttonStyle(GoldButton()) }
                }.padding(.top, 4)
            }
        }
    }
    private func side(_ icon: String, _ name: String, _ go: @escaping () -> Void) -> some View {
        Button(action: go) { Image(systemName: icon) }.buttonStyle(LineButton()).frame(width: controlHeight).accessibilityLabel(name).help(name)
    }
}

/// One thing to try, in a single quiet line: it changes with what is in view, and once a day.
struct IdeaPill: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        if let i = model.scene.suggest.first, model.scene.panel == nil {
            Button { model.run(i.id) } label: {
                HStack(spacing: 8) {
                    Image(systemName: i.icon).font(.system(size: 13)).foregroundStyle(Color.gold)
                    Text("Try").foregroundStyle(Color.soft)
                    Text(i.title).lineLimit(1)
                    Image(systemName: "chevron.right").font(.system(size: 10)).foregroundStyle(Color.soft)
                }.font(.ui(13)).padding(.horizontal, 14).frame(height: 36).contentShape(.capsule)
            }
            .buttonStyle(.plain).glass(18)
            .contextMenu {
                Button("Show another idea", systemImage: "arrow.triangle.2.circlepath") { model.send("anotherIdea") }
                Button("Stop suggesting", systemImage: "bell.slash") { model.send("suggestions", ["on": false]); model.note = "Suggestions are off. Settings turns them back on." }
            }
            .accessibilityLabel("Try: \(i.title)").accessibilityHint(i.note).help(i.note)
            .transition(.opacity)
        }
    }
}
