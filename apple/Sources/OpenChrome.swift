#if os(iOS)
import SwiftUI

/// A wide or large screen: the view fills all of it. What floats over it is small, keeps clear of
/// the fold, and opens into more only when asked.
struct OpenChrome: View {
    @Environment(AppModel.self) private var model
    var size: CGSize, insets: EdgeInsets, fold: CGFloat?
    @Binding var cardHeight: CGFloat
    private var wide: Bool { size.width > size.height }
    /// Where the left half ends, short of the fold.
    private var half: CGFloat { (fold ?? size.width / 2) - 14 }
    private var edge: CGFloat { 20 }
    /// An iPhone on its side has little height to share.
    private var low: Bool { size.height < 560 }
    /// A closed Duo's camera is in a corner, the lower right one when it is turned that way.
    private var corner: CGFloat { low ? trailing : edge }
    private var tabsWidth: CGFloat { low ? min(half, edge + (size.width - edge - corner - 10) * 0.485) : half }

    var body: some View {
        ZStack {
            if model.covered { Color.clear.allowsHitTesting(false) }
            else if model.bare { BareButton().frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing).padding(.top, top).padding(.trailing, trailing); KeptClock().padding(.bottom, bottom) }
            else if model.stage == .none, model.tab == .pictures || model.tab == .tours { gallery }
            else {
                head.frame(maxHeight: .infinity, alignment: .top)
                if model.stage == .none, model.tab == .explore, !model.docked { SideRuler().frame(maxWidth: .infinity, alignment: .trailing).padding(.trailing, 6) }
                if panelOpen { panel }
                foot.frame(maxHeight: .infinity, alignment: .bottom)
            }
        }
        .task(id: "\(model.tab)\(model.tonight?.start ?? 0)") { if model.tab == .tonight, model.tonight != nil, model.stage == .none { model.lookUp() } }
    }
    private var top: CGFloat { max(20, insets.top) }
    private var trailing: CGFloat { max(edge, insets.trailing) }
    private var panelOpen: Bool { model.panelOpen }

    /// Pictures and tours fill the screen: they are what there is to look at.
    private var gallery: some View {
        ZStack(alignment: .bottom) {
            Color.night
            Group { if model.tab == .pictures { PicturesView(bottom: 90) } else { ToursGallery(bottom: 90) } }
                .padding(.top, insets.top).padding(.leading, insets.leading).padding(.trailing, insets.trailing)
            LinearGradient(colors: [.clear, .night], startPoint: .top, endPoint: .bottom).frame(height: 110).allowsHitTesting(false)
            foot
        }
    }

    private var head: some View {
        HStack(alignment: .top, spacing: 10) {
            switch model.stage {
            case .none, .sky:
                if model.tab == .explore {
                    SceneTitle()
                } else if model.stage == .sky, !model.details {
                    VStack(alignment: .leading, spacing: 10) {
                        SkyTitle()
                        Button("What’s up tonight") { model.details = true }.buttonStyle(.plain).font(.ui(14, .medium)).padding(.horizontal, 18).frame(height: 44).glass(22)
                    }
                }
            case .picture: RoundButton("chevron.left", "Back") { model.leaveStage() }
            case .tour: Button("End tour") { model.leaveStage() }.buttonStyle(.plain).font(.ui(14, .medium)).padding(.horizontal, 18).frame(height: 44).glass(22)
            }
            Spacer()
            TopButtons()
        }.padding(.top, top).padding(.leading, max(edge + 4, insets.leading)).padding(.trailing, trailing)
    }

    private var panel: some View {
        VStack(spacing: 0) {
            if model.tab == .search { SearchView(bottom: 12, limit: max(90, size.height - top - bottom - 250)) } else { TonightView(beside: true, faces: false) }
            if model.stage == .sky { Button("Close") { model.details = false }.buttonStyle(LineButton(height: 44)).padding(16) }
        }
        .frame(width: min(360, half - edge)).glass(28, dark: 0.8)
        .padding(.top, top).padding(.bottom, bottom + 72).padding(.leading, max(edge, insets.leading))
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
    private var bottom: CGFloat { max(14, insets.bottom - 6) }

    private var foot: some View {
        let tabs = model.stage == .none || model.stage == .sky
        return Group {
            if wide {
                HStack(alignment: .bottom, spacing: 0) {
                    Group { if tabs { TabStrip().frame(maxWidth: 380) } }.padding(.leading, edge).frame(width: tabsWidth, alignment: .leading)
                    Group { if model.docked { Color.clear.frame(height: 1) } else { card } }.padding(.leading, low ? 10 : 28).padding(.trailing, corner).frame(maxWidth: .infinity, alignment: .trailing)
                }
            } else {
                VStack(spacing: 10) { if !model.docked { card; if tabs { TabStrip() } } }.frame(maxWidth: 440).padding(.horizontal, edge)
            }
        }.padding(.bottom, bottom)
    }

    @ViewBuilder private var card: some View {
        Group {
            switch model.stage {
            case .none: if model.tab == .explore { VStack(alignment: .trailing, spacing: 10) { IdeaPill(); Clock().padding(6).padding(.trailing, 4).frame(maxWidth: 340).glass(28) } }
            case .sky: SkyPill()
            case .picture: Folding(title: model.picture?.title ?? "", note: model.picture?.distance.map { "\($0) away" }, limit: size.height * 0.62, start: true) { PictureCard() }
            case .tour: Folding(title: model.scene.tour?.name ?? "", note: nil, limit: size.height * (low ? 0.6 : 0.5), start: low) { TourCard() }
            }
        }.frame(maxWidth: 380, alignment: .trailing).onGeometryChange(for: CGFloat.self) { $0.size.height } action: { cardHeight = $0 }
    }
}

/// Clears everything off the view, and brings it back.
struct BareButton: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        RoundButton(model.bare ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right", model.bare ? "Show the controls" : "Hide the controls") { model.setBare(!model.bare) }
            .opacity(model.bare ? 0.55 : 1)
    }
}

/// The clock, when the clear view has been told to keep it.
struct KeptClock: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        if model.scene.keepClock { Clock().padding(6).padding(.trailing, 4).frame(maxWidth: 340).glass(28).padding(.horizontal, 20).frame(maxHeight: .infinity, alignment: .bottom) }
    }
}

/// A card that can be put away to its title, so it does not stand in front of what it is about.
struct Folding<Content: View>: View {
    @Environment(AppModel.self) private var model
    var title: String, note: String?, limit: CGFloat, start: Bool
    @ViewBuilder var content: Content
    @State private var folded: Bool?
    var body: some View {
        let shut = folded ?? start
        VStack(spacing: 0) {
            Button { withAnimation(.smooth) { folded = !shut } } label: {
                HStack(spacing: 12) {
                    if shut {
                        VStack(alignment: .leading, spacing: 1) { Text(title).font(.serif(20)).lineLimit(1).minimumScaleFactor(0.8); if let note { Text(note).font(.ui(13)).foregroundStyle(Color.soft) } }
                        Spacer(minLength: 0)
                        Image(systemName: "chevron.up").font(.system(size: 14, weight: .medium)).foregroundStyle(Color.soft)
                    } else { Spacer(); Image(systemName: "chevron.down").font(.system(size: 14, weight: .medium)).foregroundStyle(Color.soft) }
                }.padding(.horizontal, 20).frame(minHeight: shut ? 60 : 40).contentShape(.rect)
            }.buttonStyle(.plain).accessibilityLabel(shut ? "\(title), show details" : "Hide details")
            if !shut { Fitted(limit: limit) { content.padding([.horizontal, .bottom], 20) } }
        }.glass(28, dark: 0.75)
    }
}

struct SkyTitle: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text("Tonight").font(.serif(34)).accessibilityAddTraits(.isHeader)
            Text(model.place?.name ?? "").font(.ui(14)).foregroundStyle(Color(white: 0.88))
        }.shadow(color: .black.opacity(0.8), radius: 4)
    }
}

/// Which way the night view faces, and the ways to turn it, in one line.
struct SkyPill: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        HStack(spacing: 4) {
            ForEach(FaceControl.ways, id: \.0) { w in
                Button(w.0) { model.point(false); model.send("face", ["alt": w.2, "az": w.3]) }.buttonStyle(.plain).font(.ui(15, .medium)).frame(maxWidth: .infinity, minHeight: 44).contentShape(.rect).accessibilityLabel("Face \(w.1)")
            }
            if model.canPoint {
                Button { model.point(!model.pointing) } label: { Image(systemName: "iphone.gen3.radiowaves.left.and.right").foregroundStyle(model.pointing ? Color.gold : .white).frame(maxWidth: .infinity, minHeight: 44).contentShape(.rect) }
                    .buttonStyle(.plain).accessibilityLabel("Follow where I point my phone").accessibilityAddTraits(model.pointing ? .isSelected : [])
            }
        }.padding(.horizontal, 10).padding(.vertical, 6).frame(maxWidth: 320).glass(28)
    }
}

/// The eight distances as a bare scale up the side of the view, Earth at the foot. Its names show only while it is used.
struct SideRuler: View {
    @Environment(AppModel.self) private var model
    @State private var dragged: Int?
    var body: some View {
        let levels = model.catalog.levels, n = max(levels.count, 1), on = dragged ?? model.scene.level, step: CGFloat = 34
        VStack(alignment: .trailing, spacing: 0) {
            ForEach(levels.reversed()) { l in
                HStack(spacing: 10) {
                    if dragged != nil { Text(l.name).font(.ui(13, l.index == on ? .semibold : .regular)).foregroundStyle(l.index == on ? Color.gold : .white).lineLimit(1).fixedSize().shadow(color: .black, radius: 3) }
                    Capsule().fill(l.index == on ? Color.gold : .white.opacity(0.75)).frame(width: l.index == on ? 24 : 12, height: l.index == on ? 4 : 2).shadow(color: .black.opacity(0.8), radius: 2).frame(width: 30, alignment: .trailing)
                }.frame(height: step)
            }
        }
        .padding(.trailing, 10).frame(width: 52, alignment: .trailing)
        .contentShape(.rect)
        .gesture(DragGesture(minimumDistance: 0)
            .onChanged { dragged = min(n, max(1, n - Int($0.location.y / step))) }
            .onEnded { _ in if let d = dragged { model.level(d); model.scene.level = d }; withAnimation(.smooth.delay(0.5)) { dragged = nil } })
        .sensoryFeedback(.selection, trigger: dragged)
        .accessibilityElement()
        .accessibilityLabel("Distance")
        .accessibilityValue(levels.first { $0.index == on }?.name ?? "")
        .accessibilityAdjustableAction { model.level(min(n, max(1, on + ($0 == .increment ? 1 : -1)))) }
    }
}
#endif
