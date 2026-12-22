#if os(macOS)
import SwiftUI

struct MacChrome: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        if model.bare {
            RoundButton("eye", "Show the controls") { model.setBare(false) }.opacity(0.55).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing).padding(20)
            if model.scene.keepClock { Clock().padding(8).frame(maxWidth: 420).glass(30).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom).padding(20) }
        } else if !model.covered {
            ZStack(alignment: .topLeading) {
                if model.stage == .none && (model.tab == .pictures || model.tab == .tours) {
                    Color.panel
                    Group { if model.tab == .pictures { PicturesView() } else { ToursGallery() } }.padding(.leading, 252)
                }
                // Starts below the window's own three buttons, which float over the sky.
                if model.stage != .tour { sidebar.padding(10).padding(.top, 28) }
                stage
            }
            .task(id: "\(model.tab)\(model.tonight?.start ?? 0)") { if model.tab == .tonight, model.tonight != nil, model.stage == .none { model.lookUp() } }
        }
    }

    private var sidebar: some View {
        ScrollView { VStack(alignment: .leading, spacing: 1) {
            Text("Cosmic Sightlines").font(.serif(19)).padding(.top, 12).padding(.leading, 10).padding(.bottom, 10)
            heading("Distance")
            ForEach(model.catalog.levels.reversed()) { l in
                line(l.name, on: model.tab == .explore && model.stage == .none && model.scene.level == l.index, icon: nil) { model.level(l.index) }
            }
            heading("Library").padding(.top, 14)
            ForEach(Tab.allCases.dropFirst()) { t in
                line(t.rawValue, on: model.tab == t, icon: t.icon, count: t == .pictures ? model.catalog.pictures.count : nil) { model.go(t) }
            }
            line("Places", on: model.scene.panel == "explore", icon: "globe.americas") { model.openPanel("explore") }
            heading("Other ways to look").padding(.top, 14)
            ForEach(Way.allCases) { w in line(w.name, on: model.scene.panel == w.rawValue, icon: w.icon) { model.openPanel(w.rawValue) } }
        } }.scrollIndicators(.never).scrollBounceBehavior(.basedOnSize).padding(10).frame(width: 232, alignment: .leading).frame(maxHeight: .infinity).glass(18).gesture(WindowDragGesture())
    }
    private func heading(_ t: String) -> some View { Text(t).font(.ui(12, .semibold)).foregroundStyle(Color.soft).padding(.horizontal, 10).padding(.vertical, 6) }
    private func line(_ name: String, on: Bool, icon: String?, count: Int? = nil, go: @escaping () -> Void) -> some View {
        Button(action: go) {
            HStack(spacing: 10) {
                if let icon { Image(systemName: icon).frame(width: 18) } else { Capsule().frame(width: on ? 14 : 7, height: 2).frame(width: 18, alignment: .leading) }
                Text(name)
                Spacer()
                if let count { Text("\(count)").foregroundStyle(Color.soft) }
            }.font(.ui(13)).foregroundStyle(on ? Color.gold : .white).padding(.horizontal, 10).frame(height: 31).background(on ? Color.gold.opacity(0.16) : .clear, in: .rect(cornerRadius: 8)).contentShape(.rect)
        }.buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : [])
    }

    @ViewBuilder private var stage: some View {
        switch model.stage {
        case .none where model.tab == .search:
            SearchView(bottom: 12, limit: 420).frame(width: 420).glass(24, dark: 0.8).padding(.top, 70).frame(maxWidth: .infinity, alignment: .top).padding(.leading, 252)
        case .none where model.tab == .explore || model.tab == .tonight:
            VStack {
                HStack(alignment: .top) { if model.tab == .explore { VStack(alignment: .leading, spacing: 14) { SceneTitle(blurb: true); IdeaPill() } }; Spacer(); TopButtons() }
                if model.tab == .tonight, model.place == nil {
                    VStack(alignment: .leading, spacing: 14) { Text("Tonight").font(.serif(30)); Text("See what is up above you, and stand under it.").font(.ui(15)); PlaceChooser() }.padding(26).frame(width: 420).glass(24, dark: 0.8).padding(.top, 80)
                }
                Spacer()
                if model.tab == .explore { Clock().padding(8).frame(maxWidth: 420).glass(30).frame(maxWidth: .infinity, alignment: model.docked ? .leading : .center) }
            }.padding(.leading, 270).padding([.trailing, .vertical], 20)
        case .none: EmptyView()
        case .picture:
            HStack(alignment: .top) { Spacer(); if !model.docked { side { PictureCard(); Button("Back to all pictures") { model.leaveStage(); model.tab = .pictures }.buttonStyle(LineButton()) } }; }.padding(.top, 58).padding(20).overlay(alignment: .topTrailing) { TopButtons().padding(20) }
        case .tour:
            VStack(alignment: .trailing) {
                HStack(spacing: 10) { Button("End tour") { model.leaveStage() }.buttonStyle(.plain).font(.ui(13, .medium)).padding(.horizontal, 18).frame(height: 44).glass(22); TopButtons() }
                Spacer()
                if !model.docked { ScrollView { TourCard(steps: true).padding(24) }.scrollBounceBehavior(.basedOnSize).fixedSize(horizontal: false, vertical: true).frame(width: 400).glass(24, dark: 0.8) }
            }.frame(maxWidth: .infinity, alignment: .trailing).padding(22)
        case .sky:
            VStack(alignment: .leading) {
                HStack(alignment: .top) {
                    TonightHeader().frame(width: 340)
                    Spacer()
                    VStack(alignment: .trailing, spacing: 14) { TopButtons(); if !model.docked, let t = model.tonight { side { MoonCard(tonight: t, south: (model.place?.lat ?? 0) < 0); EclipseList(tonight: t) } } }
                }
                Spacer()
                HStack(spacing: 14) {
                    if let n = model.scene.night { Text("\(n.facing), \(n.height)").font(.ui(13)).monospacedDigit() }
                    FaceControl().frame(width: 260)
                }.padding(10).padding(.leading, 8).glass(28)
                if let t = model.tonight { NightChart(tonight: t, row: 22).padding(16).glass(22, dark: 0.8) }
            }.padding(.leading, 262).padding([.trailing, .vertical], 20)
        }
    }
    private func side<C: View>(@ViewBuilder _ c: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 14, content: c).padding(20).frame(width: 300).glass(18, dark: 0.8)
    }
}
#endif
