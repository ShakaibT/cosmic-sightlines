import SwiftUI
import WebKit

@main
struct CosmicSightlinesApp: App {
    @State private var model = AppModel()
    var body: some Scene {
        #if os(macOS)
        Window("Cosmic Sightlines", id: "main") {
            RootView().environment(model).frame(minWidth: 1000, minHeight: 680).preferredColorScheme(.dark)
        }
        .windowStyle(.hiddenTitleBar)
        .defaultSize(width: 1440, height: 900)
        .commands {
            CommandMenu("View of the Universe") {
                Button("Home") { model.home() }.keyboardShortcut("0")
                Button("Closer") { model.send("zoom", ["factor": 0.7]) }.keyboardShortcut("=")
                Button("Farther") { model.send("zoom", ["factor": 1 / 0.7]) }.keyboardShortcut("-")
                Button(model.bare ? "Exit Clear View" : "Clear View") { model.setBare(!model.bare) }.keyboardShortcut("e")
                Divider()
                ForEach(model.catalog.levels) { l in Button(l.name) { model.level(l.index) }.keyboardShortcut(KeyEquivalent(Character("\(l.index)"))) }
                Divider()
                ForEach(Tab.allCases.dropFirst()) { t in Button(t.rawValue) { model.go(t) } }
                Divider()
                ForEach(Way.allCases) { w in Button(w.name) { model.openPanel(w.rawValue) } }
                Divider()
                Button("Places to Go") { model.openPanel("explore") }
                Button("Layers and Motions") { model.openPanel("layers") }.keyboardShortcut("l")
                Button("Details") { model.openPanel("details") }.keyboardShortcut("i")
                Button("Save a Picture or Video") { model.openPanel("capture") }.keyboardShortcut("s")
                Button("Copy a Link to This View") { model.shareLink() }.keyboardShortcut("l", modifiers: [.command, .shift])
                Button("Date and Time") { model.choosingTime = true }.keyboardShortcut("t")
            }
        }
        #else
        WindowGroup { RootView().environment(model).preferredColorScheme(.dark) }
        #endif
    }
}

#if os(iOS)
struct SceneView: UIViewRepresentable {
    let web: WKWebView
    func makeUIView(context: Context) -> WKWebView { web }
    func updateUIView(_ v: WKWebView, context: Context) {}
}
#else
struct SceneView: NSViewRepresentable {
    let web: WKWebView
    func makeNSView(context: Context) -> WKWebView { web }
    func updateNSView(_ v: WKWebView, context: Context) {}
}
#endif

/// How the screen is shared between the view and its controls.
enum Plan: Equatable {
    /// The view fills the screen; controls float over it.
    case over
    /// The same on a wide or large screen: any iPhone held sideways, an open Duo, flat or held like a book. The fold, if it runs down the screen, is at `x`.
    case open(CGFloat?)
    /// The view above `y`, controls below (a half-folded Duo standing on a table).
    case lowerPanel(CGFloat)
}

struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.scenePhase) private var phase
    @State private var cardHeight: CGFloat = 0
    @State private var headHeight: CGFloat = 0

    var body: some View {
        @Bindable var model = model
        GeometryReader { g in
            let full = CGSize(width: g.size.width + g.safeAreaInsets.leading + g.safeAreaInsets.trailing, height: g.size.height + g.safeAreaInsets.top + g.safeAreaInsets.bottom)
            let plan = plan(g, full)
            ZStack(alignment: .topLeading) {
                Color.night
                SceneView(web: model.web)
                    .frame(width: sceneFrame(plan, full).width, height: sceneFrame(plan, full).height)
                    .offset(x: sceneFrame(plan, full).minX, y: sceneFrame(plan, full).minY)
                    .accessibilityLabel("The view")
                Group {
                    #if os(macOS)
                    MacChrome()
                    #else
                    switch plan {
                    case .over: PhoneChrome(insets: g.safeAreaInsets, cardHeight: $cardHeight, headHeight: $headHeight)
                    case .open(let x): OpenChrome(size: full, insets: g.safeAreaInsets, fold: x, cardHeight: $cardHeight)
                    case .lowerPanel(let y): TableChrome(top: y, insets: g.safeAreaInsets)
                    }
                    #endif
                }.frame(width: full.width, height: full.height).opacity(model.ready ? 1 : 0)
                if model.scene.viewer != nil {
                    RoundButton("xmark", "Close the full picture") { model.send("viewer", ["id": NSNull()]); model.scene.viewer = nil }
                        .padding(.top, max(g.safeAreaInsets.top, 16)).padding(.trailing, 16 + g.safeAreaInsets.trailing).frame(maxWidth: .infinity, alignment: .trailing)
                }
                // The welcome speaks of the clock: show it, working, while every other control is still put away.
                if model.ready, model.scene.panel == "welcome", model.scene.welcomeShows.contains("timeline") {
                    Clock().padding(.horizontal, 16).padding(.vertical, 10).frame(maxWidth: 420).glass(24)
                        .padding(.horizontal, 16).padding(.top, max(g.safeAreaInsets.top + 8, 20)).frame(maxWidth: .infinity).transition(.opacity)
                }
                Note().frame(maxWidth: .infinity).padding(.top, g.safeAreaInsets.top + 76)
                if model.showSpeed {
                    Text("\(model.scene.fps) fps, \(model.scene.quality)\(model.restarts > 0 ? ", \(model.restarts) restarts" : "")").font(.system(size: 11, design: .monospaced)).padding(.horizontal, 8).padding(.vertical, 3).background(.black.opacity(0.6), in: .capsule)
                        .frame(maxWidth: .infinity).padding(.top, max(4, g.safeAreaInsets.top - 4)).allowsHitTesting(false)
                }
                if !model.ready { Opening().frame(width: full.width, height: full.height) }
            }
            .frame(width: full.width, height: full.height).ignoresSafeArea()
            .onChange(of: shiftKey(plan, full, g.safeAreaInsets), initial: true) { shift(plan, full, g.safeAreaInsets) }
        }
        .ignoresSafeArea(.keyboard)
        .background(Color.night).foregroundStyle(.white)
        .animation(.smooth(duration: 0.3), value: model.stage)
        .animation(.smooth(duration: 0.3), value: model.ready)
        .sheet(isPresented: $model.choosingPlace) {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    HStack { Text("Where are you?").font(.serif(26)); Spacer(); RoundButton("xmark", "Close") { model.choosingPlace = false } }
                    PlaceChooser()
                }.padding(24)
            }.frame(minWidth: 340, minHeight: 420).presentationBackground(Color.panel).presentationDetents([.medium, .large]).foregroundStyle(.white)
        }
        .sheet(isPresented: $model.choosingTime) { TimeSheet().sheetSize().presentationBackground(Color.panel).presentationDetents([.medium, .large]).foregroundStyle(.white) }
        #if os(iOS)
        .sheet(item: $model.outgoing) { o in ShareSheet(items: o.items).presentationDetents([.medium, .large]) }
        #endif
        .onChange(of: phase) { if phase != .active { model.point(false) } else { Task { await model.refreshTonight() } } }
    }

    private func sceneFrame(_ p: Plan, _ s: CGSize) -> CGRect {
        switch p {
        // The full picture always gets the whole screen.
        case _ where model.scene.viewer != nil: CGRect(origin: .zero, size: s)
        case .over, .open: CGRect(origin: .zero, size: s)
        case .lowerPanel(let y): CGRect(x: 0, y: 0, width: s.width, height: y)
        }
    }

    private func plan(_ g: GeometryProxy, _ s: CGSize) -> Plan {
        #if os(macOS)
        return .over
        #else
        guard min(s.width, s.height) > 560 else { return s.width > s.height ? .open(nil) : .over }
        // Where the screen folds, if it does, and whether it is bent there now: the system knows both.
        var fold: CGRect?, bent: CGRect?
        if #available(iOS 27.1, *) {
            fold = g.reservedRegions(kind: .division, options: .includeInactive).first?.frame
            bent = g.reservedRegions(kind: .division).first?.frame
        }
        if s.width > s.height { return .open(fold.map { $0.midX + g.safeAreaInsets.leading }) }
        // Only a bent screen standing on a table is split in two. Flat, the view has all of it.
        return bent.map { .lowerPanel($0.midY + g.safeAreaInsets.top) } ?? .open(nil)
        #endif
    }

    private func shiftKey(_ p: Plan, _ s: CGSize, _ i: EdgeInsets) -> String { "\(p)\(s)\(cardHeight)\(headHeight)\(model.stage)\(model.tab)\(model.ready)\(model.scene.viewer ?? "")\(model.bare)\(model.panelOpen)\(model.docked)\(model.covered)" }
    private func shift(_ p: Plan, _ s: CGSize, _ i: EdgeInsets) {
        #if os(macOS)
        let side: CGFloat = model.stage == .none ? 0 : model.stage == .tour ? 424 : 320
        if model.bare || model.covered { model.clear(size: s, top: 0, bottom: 0, left: 0, right: 0, edges: i) }
        else { model.clear(size: s, top: 0, bottom: model.stage == .sky ? 220 : 0, left: model.stage == .tour ? 0 : 252, right: model.docked ? max(side, 400) : side, edges: i) }
        #else
        let wide = s.width > s.height
        switch p {
        case _ where model.scene.panel == "welcome" && !wide: model.clear(size: s, top: 0, bottom: s.height * 0.3, left: 0, right: 0, edges: i)
        case _ where model.bare || model.covered: model.clear(size: s, top: 0, bottom: 0, left: 0, right: 0, edges: i)
        // The website's sheet takes the lower half of an upright screen, and a column of a wide one (see the .native rules in styles.css).
        case .over where model.docked, .open where model.docked && !wide: model.clear(size: s, top: headHeight + i.top, bottom: s.height * 0.52, left: 0, right: 0, edges: i)
        case .over: model.clear(size: s, top: headHeight + i.top, bottom: cardHeight, left: 0, right: 0, edges: i)
        // Small controls leave the subject in the middle; only a card or a panel with something to read moves it over.
        case .open where wide: model.clear(size: s, top: 0, bottom: 0, left: model.panelOpen ? min(380, s.width * 0.45) : 0, right: model.docked || cardHeight > 150 ? min(400, s.width * 0.45) : 0, credit: 84, edges: i)
        case .open: model.clear(size: s, top: 0, bottom: cardHeight > 150 ? cardHeight : 0, left: 0, right: 0, credit: cardHeight + 84, edges: i)
        case .lowerPanel(let y): model.clear(size: CGSize(width: s.width, height: y), top: 0, bottom: 0, left: 0, right: model.docked ? min(400, s.width * 0.45) : 0, edges: EdgeInsets(top: i.top, leading: i.leading, bottom: 0, trailing: i.trailing))
        }
        #endif
    }
}

struct Opening: View {
    var body: some View {
        VStack(spacing: 14) {
            Text("Cosmic Sightlines").font(.serif(30))
            ProgressView().tint(Color.gold)
            Text("Loading the sky").font(.ui(14)).foregroundStyle(Color.soft)
        }.frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.night)
    }
}

private extension View {
    /// A Mac sheet takes its size from its content; on iPhone a least height taller than the half sheet cuts off the top.
    @ViewBuilder func sheetSize() -> some View {
        #if os(macOS)
        frame(minWidth: 340, minHeight: 440)
        #else
        self
        #endif
    }
}
