#if os(iOS)
import SwiftUI

struct TabStrip: View {
    @Environment(AppModel.self) private var model
    var floating = true
    var body: some View {
        HStack(spacing: 4) {
            ForEach(Tab.allCases) { t in
                let on = model.tab == t
                Button { model.go(t) } label: {
                    VStack(spacing: 3) { Image(systemName: on ? t.icon + (t == .tours || t == .search ? "" : ".fill") : t.icon).font(.system(size: 18)).frame(height: 22); Text(t.rawValue).font(.system(size: 11)) }
                        .frame(maxWidth: .infinity, minHeight: 52).foregroundStyle(on ? Color.gold : Color(white: 0.86))
                        .background(on ? .white.opacity(0.1) : .clear, in: .rect(cornerRadius: 26, style: .continuous)).contentShape(.rect)
                }.buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : [])
            }
        }.padding(4).modifier(Float(on: floating))
    }
    private struct Float: ViewModifier { var on: Bool; func body(content: Content) -> some View { if on { content.glass(30) } else { content } } }
}

/// Controls floating over a full-screen view: every iPhone held upright, a closed Duo among them.
struct PhoneChrome: View {
    @Environment(AppModel.self) private var model
    var insets: EdgeInsets
    @Binding var cardHeight: CGFloat
    @Binding var headHeight: CGFloat
    @State private var folded = false
    var body: some View {
        GeometryReader { g in
            ZStack(alignment: .bottom) {
                if model.covered { Color.clear.allowsHitTesting(false) }
                else if model.bare { BareButton().padding(.top, max(insets.top + 4, 16)).padding(.trailing, 20 + insets.trailing).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing); KeptClock().padding(.bottom, max(12, insets.bottom - 8)) }
                else if model.stage == .none && model.tab != .explore { page }
                else {
                    LinearGradient(colors: [.black.opacity(0.6), .clear], startPoint: .top, endPoint: .bottom).frame(height: 190).frame(maxHeight: .infinity, alignment: .top).allowsHitTesting(false)
                    head.padding(.horizontal, 20).padding(.top, max(insets.top + 4, 16)).padding(.leading, insets.leading).padding(.trailing, insets.trailing).frame(maxHeight: .infinity, alignment: .top)
                    if !model.docked { foot(limit: g.size.height * 0.58)
                        .padding(.horizontal, 12).padding(.bottom, max(12, insets.bottom - 8))
                        .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { cardHeight = $0 }
                        .frame(maxWidth: .infinity, alignment: .leading) }
                }
            }
        }
        .onChange(of: model.scene.picture) { folded = false }
    }

    private var page: some View {
        ZStack(alignment: .bottom) {
            Color.night
            Group {
                switch model.tab {
                case .pictures: PicturesView(bottom: 90)
                case .tours: ToursView(bottom: 90)
                case .search: SearchView(bottom: 90)
                default: TonightView(bottom: 90)
                }
            }.padding(.top, insets.top).padding(.leading, insets.leading).padding(.trailing, insets.trailing)
            LinearGradient(colors: [.clear, .night], startPoint: .top, endPoint: .bottom).frame(height: 110).allowsHitTesting(false)
            TabStrip().padding(.horizontal, 16).padding(.bottom, max(12, insets.bottom - 8)).frame(maxWidth: 520)
        }
    }

    @ViewBuilder private var head: some View {
        HStack(alignment: .top) {
            switch model.stage {
            case .none:
                SceneTitle()
                Spacer()
                TopButtons()
            case .picture:
                RoundButton("chevron.left", "Back") { model.leaveStage() }
                Spacer()
                TopButtons()
            case .tour:
                RoundButton("xmark", "End tour") { model.leaveStage() }
                Text(model.scene.tour?.title ?? "").font(.ui(14)).lineLimit(2).shadow(color: .black, radius: 4).frame(minHeight: 44)
                Spacer()
                TopButtons()
            case .sky:
                RoundButton("chevron.left", "Back to Tonight") { model.leaveStage() }
                Spacer()
                if let n = model.scene.night { Text("\(n.facing), \(n.height)").font(.ui(13)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.7).padding(.horizontal, 12).frame(height: 44).glass(22) }
                Spacer(minLength: 0)
                TopButtons()
            }
        }.onGeometryChange(for: CGFloat.self) { $0.size.height } action: { headHeight = $0 }
    }

    @ViewBuilder private func foot(limit: CGFloat) -> some View {
        switch model.stage {
        case .none:
            VStack(spacing: 12) {
                IdeaPill().frame(maxWidth: .infinity, alignment: .leading)
                VStack(spacing: 8) { Ruler(); Divider().overlay(.white.opacity(0.12)); Clock() }.padding(16).glass(24)
                TabStrip()
            }
        case .picture:
            VStack(spacing: 0) {
                // The card folds down to its title, so the picture can be looked at whole.
                Button { withAnimation(.smooth) { folded.toggle() } } label: { Capsule().fill(.white.opacity(0.35)).frame(width: 40, height: 5).frame(maxWidth: .infinity, minHeight: 30).contentShape(.rect) }
                    .buttonStyle(.plain).accessibilityLabel(folded ? "Show details" : "Hide details")
                if folded { Text(model.picture?.title ?? "").font(.serif(22)).frame(maxWidth: .infinity, alignment: .leading).padding([.horizontal, .bottom], 22) }
                else { Fitted(limit: limit) { PictureCard().padding([.horizontal, .bottom], 22) } }
            }.glass(34, dark: 0.8)
        case .tour: Fitted(limit: limit) { TourCard().padding(22) }.glass(34, dark: 0.8)
        case .sky: VStack(alignment: .leading) { FaceControl() }.padding(18).glass(34, dark: 0.8)
        }
    }
}

/// What the panel beside or below the view holds.
struct PanelContent: View {
    @Environment(AppModel.self) private var model
    var tourInPanel: Bool
    var body: some View {
        Group {
            if model.stage == .picture {
                ScrollView { VStack(alignment: .leading, spacing: 14) { RoundButton("chevron.left", "Back") { model.leaveStage() }; PictureCard() }.padding(24) }
            } else if model.stage == .tour, tourInPanel {
                ScrollView { VStack(alignment: .leading, spacing: 14) { HStack { Text(model.scene.tour?.title ?? "").font(.ui(14)).foregroundStyle(Color.soft); Spacer(); Button("End tour") { model.leaveStage() }.buttonStyle(LineButton(height: 44)).frame(width: 110) }; TourCard() }.padding(24) }
            } else {
                switch model.tab {
                case .explore: ExplorePanel()
                case .search: SearchView()
                case .pictures: PicturesView()
                case .tours: ToursView(list: true)
                case .tonight: TonightView(beside: model.stage == .sky).task(id: model.tonight?.start) { if model.tonight != nil, model.stage == .none { model.lookUp() } }
                }
            }
        }.frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// A half-folded Duo standing on a table: the view on the upper half, controls on the lower.
struct TableChrome: View {
    @Environment(AppModel.self) private var model
    var top: CGFloat, insets: EdgeInsets
    var body: some View {
        if !model.covered {
            VStack(spacing: 0) {
                HStack { Spacer(); TopButtons() }.padding(.top, max(28, insets.top)).padding(.horizontal, 28).frame(height: top, alignment: .top)
                VStack(spacing: 0) { PanelContent(tourInPanel: true); TabStrip(floating: false).padding(.horizontal, 28) }
                    .padding(.bottom, max(14, insets.bottom)).background(Color.panel).overlay(alignment: .top) { Rectangle().fill(.white.opacity(0.14)).frame(height: 1) }
            }
        }
    }
}
#endif
