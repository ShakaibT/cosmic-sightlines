import CoreLocation
import Observation
import SwiftUI
import UserNotifications
import WebKit
#if os(iOS)
import CoreMotion
#endif

enum Tab: String, CaseIterable, Identifiable {
    case explore = "Explore", pictures = "Pictures", tours = "Tours", tonight = "Tonight", search = "Search"
    var id: String { rawValue }
    var icon: String {
        switch self {
        case .explore: "safari"
        case .pictures: "photo"
        case .tours: "point.topleft.down.to.point.bottomright.curvepath"
        case .tonight: "moon"
        case .search: "magnifyingglass"
        }
    }
}

/// What the view is busy with, apart from free exploring.
enum Stage: Equatable { case none, picture, tour, sky }

@MainActor @Observable
final class AppModel: NSObject {
    var tab = Tab.explore
    var stage = Stage.none
    var catalog = Catalog()
    var scene = SceneState()
    var dials = Dials()
    var tonight: Tonight?
    var place: Place? { didSet { UserDefaults.standard.set(try? JSONEncoder().encode(place), forKey: "place") } }
    var cities: [City] = []
    var placeNote = ""
    var choosingPlace = false
    /// The clear view: every control is put away, and the guide lines with them.
    private(set) var bare = false
    func setBare(_ on: Bool) { withAnimation(.smooth) { bare = on }; send("clear", ["on": on]) }
    var choosingTime = false
    var note: String?
    var outgoing: Outgoing?
    @ObservationIgnored private var opened = Date.distantPast
    /// Tonight's times and eclipses are open over the sky, on a large screen.
    var details = false
    var query = ""
    var hits: [Hit] = []
    /// A panel stands at the left of a large screen.
    var panelOpen: Bool { !bare && ((stage == .none && (tab == .search || tab == .tonight)) || (stage == .sky && details)) }
    var ready = false
    var restarts = 0
    var pointing = false
    var showSpeed = UserDefaults.standard.bool(forKey: "showSpeed") { didSet { UserDefaults.standard.set(showSpeed, forKey: "showSpeed") } }
    var reminded = Set(UserDefaults.standard.array(forKey: "reminded") as? [Double] ?? [])
    var reminderNote = ""

    @ObservationIgnored private(set) var web: WKWebView!
    @ObservationIgnored private let locator = CLLocationManager()
    @ObservationIgnored private var wanted = false
    @ObservationIgnored private var lastShift = ""
    #if os(iOS)
    @ObservationIgnored private let motion = CMMotionManager()
    #endif

    override init() {
        super.init()
        if let d = UserDefaults.standard.data(forKey: "place") { place = try? JSONDecoder().decode(Place?.self, from: d) }
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(WebFiles(), forURLScheme: WebFiles.scheme)
        config.userContentController.add(Relay(self), name: "cosmic")
        // Start sharper than a browser on a phone would; the person can change it, and the choice is kept.
        #if os(iOS)
        let first = "medium"
        #else
        let first = "high"
        #endif
        config.userContentController.addUserScript(WKUserScript(source: "if (!localStorage.getItem('app-started')) { localStorage.setItem('app-started', '1'); localStorage.getItem('cosmic-sightlines.quality') || localStorage.setItem('cosmic-sightlines.quality', '\(first)') }", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.mediaTypesRequiringUserActionForPlayback = []
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.underPageBackgroundColor = .black
        #if os(iOS)
        web.isOpaque = false
        web.backgroundColor = .black
        web.scrollView.isScrollEnabled = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.pinchGestureRecognizer?.isEnabled = false
        #endif
        #if DEBUG
        web.isInspectable = true
        #endif
        web.load(URLRequest(url: WebFiles.home))
        locator.delegate = self
        locator.desiredAccuracy = kCLLocationAccuracyKilometer
    }

    // MARK: Talking to the web view

    func send(_ name: String, _ args: [String: Any] = [:]) {
        web.callAsyncJavaScript("window.cosmic && window.cosmic.do(name, args)", arguments: ["name": name, "args": args], in: nil, in: .page)
    }
    func ask<T: Decodable>(_ name: String, _ args: [String: Any] = [:], as: T.Type) async -> T? {
        guard let text = try? await web.callAsyncJavaScript("return window.cosmic ? window.cosmic.do(name, args) : null", arguments: ["name": name, "args": args], in: nil, contentWorld: .page) as? String else { return nil }
        return try? JSONDecoder().decode(T.self, from: Data(text.utf8))
    }

    func receive(_ type: String, _ data: Data) {
        let read = JSONDecoder()
        switch type {
        case "catalog": if let c = try? read.decode(Catalog.self, from: data) { catalog = c }
        case "state":
            guard let s = try? read.decode(SceneState.self, from: data) else { return }
            let was = scene
            scene = s
            let d = Dials(s); if d != dials { dials = d }
            // A picture tapped in the view itself opens its card; a tour or a card closed from that side closes here.
            if s.picture != was.picture, s.picture != nil, stage == .none { stage = .picture }
            if was.tour != nil, s.tour == nil, stage == .tour { stage = .none }
            if was.night != nil, s.night == nil, stage == .sky { stage = .none; point(false) }
            if was.picture != nil, s.picture == nil, s.panel == nil, stage == .picture, Date.now.timeIntervalSince(opened) > 1.5 { stage = .none }
            // A tour started from a panel or a key, rather than from the list of tours.
            if was.tour == nil, s.tour != nil, stage == .none { tab = .tours; stage = .tour }
            if s.clear != was.clear { withAnimation(.smooth) { bare = s.clear } }
            if s.panel != nil, was.panel == nil, stage == .none, tab == .pictures || tab == .tours { tab = .explore }
        case "search": go(.search)
        case "copy": if let t = try? read.decode(String.self, from: data) { copy(t) }
        case "share": if let t = try? read.decode(String.self, from: data) { share(t) }
        case "file": if let p = try? read.decode(Piece.self, from: data) { take(p) }
        case "ready":
            ready = true
            Task { await refreshTonight() }
            // `-startDo level:5`, `picture:<id>`, `tab:Tonight` or `panel:<name>` on the command line, for screenshots.
            if let step = UserDefaults.standard.string(forKey: "startDo"), let cut = step.firstIndex(of: ":") {
                let what = String(step[..<cut]), value = String(step[step.index(after: cut)...])
                DispatchQueue.main.asyncAfter(deadline: .now() + 6) { [self] in
                    switch what {
                    case "level": level(Int(value) ?? 0)
                    case "picture": if let p = catalog.pictures.first(where: { $0.id == value }) { open(p) }
                    case "tab": if let t = Tab(rawValue: value) { tab = t }
                    case "panel": openPanel(value)
                    default: break
                    }
                }
            }
        default: break
        }
    }

    // MARK: Panels, links and files

    /// One of the website's own panels, over the view.
    func openPanel(_ name: String) {
        if ["birthday", "lineup", "game", "welcome"].contains(name) { leaveStage() }
        if stage == .none { tab = .explore }
        send("panel", ["name": name])
    }
    /// Beside the view, or under it, stands a panel of the website's.
    var docked: Bool { scene.panel != nil && !scene.panelFull }
    /// The view belongs to something that fills the screen.
    var covered: Bool { scene.viewer != nil || scene.filming || (scene.panel != nil && scene.panelFull) }
    func home() {
        point(false)
        stage = .none; tab = .explore; details = false
        send("home")
    }
    func shareLink() { Task { if let url = await ask("link", as: String.self) { share(url) } } }
    private func copy(_ text: String) {
        #if os(iOS)
        UIPasteboard.general.string = text
        #else
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
        #endif
        withAnimation { note = "Copied" }
    }
    private func share(_ text: String) {
        #if os(iOS)
        outgoing = Outgoing(items: [URL(string: text).flatMap { $0.scheme == "https" ? $0 as Any : nil } ?? text])
        #else
        copy(text)
        withAnimation { note = text.hasPrefix("https") ? "Link copied" : "Copied" }
        #endif
    }

    /// Pictures and clips arrive from the web view in pieces and are put together in a file of their own.
    private struct Piece: Decodable { var name: String, data: String, first: Bool, last: Bool }
    private func take(_ p: Piece) {
        let name = p.name.replacingOccurrences(of: "/", with: "-"), file = FileManager.default.temporaryDirectory.appending(path: name)
        do {
            guard let bytes = Data(base64Encoded: p.data) else { throw CocoaError(.fileReadCorruptFile) }
            if p.first { try bytes.write(to: file) } else {
                let h = try FileHandle(forWritingTo: file)
                defer { try? h.close() }
                try h.seekToEnd()
                try h.write(contentsOf: bytes)
            }
            guard p.last else { return }
            #if os(iOS)
            outgoing = Outgoing(items: [file])
            #else
            let panel = NSSavePanel()
            panel.nameFieldStringValue = name
            panel.begin { answer in
                guard answer == .OK, let to = panel.url else { try? FileManager.default.removeItem(at: file); return }
                do {
                    if FileManager.default.fileExists(atPath: to.path) { _ = try FileManager.default.replaceItemAt(to, withItemAt: file) } else { try FileManager.default.moveItem(at: file, to: to) }
                    self.note = "Saved"
                } catch { self.note = "The file could not be saved." }
            }
            #endif
        } catch { note = "The file could not be saved." }
    }

    // MARK: Moving about

    func go(_ to: Tab) {
        leaveStage()
        if scene.panel != nil { send("closePanel"); scene.panel = nil }
        tab = to
        details = false
        if to == .tonight { Task { await refreshTonight() } }
    }
    func leaveStage() {
        switch stage {
        case .picture: send("closePicture")
        case .tour: send("endTour")
        case .sky: point(false); send("leaveSky")
        case .none: break
        }
        stage = .none
    }
    func level(_ i: Int) { stage = .none; tab = .explore; point(false); send("level", ["index": i]) }
    func open(_ p: Catalog.Picture) {
        point(false)
        opened = .now
        scene.picture = p.id
        stage = .picture
        send("picture", ["id": p.id])
    }
    func start(_ t: Catalog.Tour) {
        point(false)
        stage = .tour
        scene.tour = .init(id: t.id, title: t.title, step: 0, count: t.steps.count, name: t.steps.first ?? "", text: "")
        send("tour", ["id": t.id])
    }
    /// The body in view, when it is one other than the places the distances are measured from.
    var visited: String? { scene.level <= 3 && !["earth", "ssb", "sun", "l2"].contains(scene.focus) ? scene.focusName : nil }
    /// Somewhere that searching or tapping led to, which the scale of distances does not lead back from.
    var away: Bool { scene.found != nil || visited != nil }
    func find() {
        let text = query
        Task {
            let got = await ask("find", ["text": text], as: [Hit].self) ?? []
            if text == query { hits = got }
        }
    }
    /// One of the things to try. Tonight's sky and the tours are the app's own; the rest the web view does.
    func run(_ id: String) {
        if id == "night" { go(.tonight); return }
        if id.hasPrefix("tour:"), let t = catalog.tours.first(where: { "tour:\($0.id)" == id }) {
            if stage == .tour { send("tourStep", ["by": 0]) } else { leaveStage() }
            tab = .tours; start(t); return
        }
        // Two pictures side by side keep the card of the one they started from.
        if !id.hasPrefix("compare:") { leaveStage(); tab = .explore; details = false }
        send("idea", ["id": id])
    }
    func visit(_ h: Hit) {
        if let p = catalog.pictures.first(where: { $0.id == h.image }) { open(p); return }
        if let i = h.idea { run(i); return }
        tab = .explore
        send("findGo", ["label": h.label, "kind": h.kind])
    }
    var picture: Catalog.Picture? { catalog.pictures.first { $0.id == scene.picture } }

    // MARK: Tonight

    func refreshTonight() async {
        guard let place else { tonight = nil; return }
        tonight = await ask("tonight", ["lat": place.lat, "lon": place.lon], as: Tonight.self)
    }
    /// The moment the sky is shown for: now when it is dark, otherwise when darkness falls.
    var skyMoment: Date {
        guard let t = tonight else { return .now }
        let dark = (t.dark ?? t.start).date
        return Date.now < dark && t.usual ? dark : .now
    }
    func lookUp() {
        guard let place else { choosingPlace = true; return }
        stage = .sky
        send("lookUp", ["name": place.name, "lat": place.lat, "lon": place.lon, "ms": skyMoment.timeIntervalSince1970 * 1000])
    }
    func choose(_ p: Place) {
        place = p
        cities = []; placeNote = ""; choosingPlace = false
        Task { await refreshTonight(); if stage == .sky { lookUp() } }
    }
    func search(_ text: String) { Task { cities = await ask("places", ["text": text], as: [City].self) ?? [] } }
    func locate() {
        placeNote = "Finding your place…"
        wanted = true
        switch locator.authorizationStatus {
        case .notDetermined: locator.requestWhenInUseAuthorization()
        case .denied, .restricted: wanted = false; placeNote = "Location is off for this app. Type a city instead."
        default: locator.requestLocation()
        }
    }

    /// Turn the sky as the phone is pointed at it.
    func point(_ on: Bool) {
        #if os(iOS)
        guard on, motion.isDeviceMotionAvailable else { pointing = false; motion.stopDeviceMotionUpdates(); return }
        pointing = true
        motion.deviceMotionUpdateInterval = 1 / 30
        // True north needs a location; magnetic north is a few degrees off in most places.
        let north: CMAttitudeReferenceFrame = [.authorizedWhenInUse, .authorizedAlways].contains(locator.authorizationStatus) ? .xTrueNorthZVertical : .xMagneticNorthZVertical
        motion.startDeviceMotionUpdates(using: north, to: .main) { [weak self] m, _ in
            guard let r = m?.attitude.rotationMatrix else { return }
            // The way the back of the phone faces, along north, west and up.
            let n = -r.m31, w = -r.m32, u = -r.m33
            let alt = asin(max(-1, min(1, u))) * 180 / .pi, az = atan2(-w, n) * 180 / .pi
            MainActor.assumeIsolated { self?.send("point", ["alt": alt, "az": az]) }
        }
        #endif
    }
    var canPoint: Bool {
        #if os(iOS)
        motion.isDeviceMotionAvailable
        #else
        false
        #endif
    }

    func remind(_ e: Tonight.Eclipse) async {
        let center = UNUserNotificationCenter.current()
        if reminded.contains(e.peak) {
            center.removePendingNotificationRequests(withIdentifiers: ["eclipse-\(Int(e.peak))"])
            reminded.remove(e.peak)
            reminderNote = "Reminder removed."
        } else {
            guard (try? await center.requestAuthorization(options: [.alert, .sound])) == true else { reminderNote = "Notifications are off for this app."; return }
            let what = UNMutableNotificationContent()
            what.title = "\(e.title) tomorrow"
            what.body = "Greatest at \(e.peak.date.formatted(date: .abbreviated, time: .shortened)), your time."
            what.sound = .default
            let when = max(e.peak.date.addingTimeInterval(-86_400), .now.addingTimeInterval(60))
            let parts = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: when)
            do {
                try await center.add(UNNotificationRequest(identifier: "eclipse-\(Int(e.peak))", content: what, trigger: UNCalendarNotificationTrigger(dateMatching: parts, repeats: false)))
                reminded.insert(e.peak)
                reminderNote = "You’ll get a reminder the day before."
            } catch { reminderNote = "The reminder could not be set." }
        }
        UserDefaults.standard.set(Array(reminded), forKey: "reminded")
    }

    // MARK: The view

    /// Keep the subject in the middle of what the panels leave free. Distances are in points.
    func clear(size: CGSize, top: CGFloat, bottom: CGFloat, left: CGFloat, right: CGFloat, credit: CGFloat? = nil, edges: EdgeInsets) {
        guard size.width > 0, size.height > 0 else { return }
        let args = ["right": (left - right) / 2 / size.width, "up": (bottom - top) / 2 / size.height, "bottom": credit ?? bottom, "left": left, "edges": [edges.top, edges.trailing, edges.bottom, edges.leading]] as [String: Any]
        let key = "\(size)\(top)\(bottom)\(left)\(right)\(credit ?? -1)\(edges)\(ready)"
        if key == lastShift { return }
        lastShift = key
        send("shift", args)
    }
}

/// Holds the model weakly: the web view keeps its message handlers for good.
private final class Relay: NSObject, WKScriptMessageHandler {
    weak var model: AppModel?
    init(_ m: AppModel) { model = m }
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let m = message.body as? [String: Any], let type = m["type"] as? String, let data = m["data"] as? String else { return }
        model?.receive(type, Data(data.utf8))
    }
}

extension AppModel: WKNavigationDelegate {
    /// The page starts over when a setting asks for it, and knows nothing then of where it was.
    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        ready = false
        stage = .none
        bare = false
        scene = SceneState()
        dials = Dials()
        lastShift = ""
        point(false)
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        restarts += 1
        ready = false
        stage = .none
        point(false)
        lastShift = ""
        webView.load(URLRequest(url: WebFiles.home))
    }
    /// Links to the outside (credits) open in the browser, never over the view.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard var url = action.request.url else { return .allow }
        // A page of the website's that asks for its own window.
        if action.targetFrame == nil, url.scheme == WebFiles.scheme, let there = URL(string: WebFiles.live + url.path() + (url.query().map { "?\($0)" } ?? "")) { url = there }
        guard ["http", "https"].contains(url.scheme) else { return .allow }
        #if os(iOS)
        await UIApplication.shared.open(url)
        #else
        NSWorkspace.shared.open(url)
        #endif
        return .cancel
    }
}

extension AppModel: CLLocationManagerDelegate {
    nonisolated func locationManagerDidChangeAuthorization(_ m: CLLocationManager) {
        MainActor.assumeIsolated { if wanted, m.authorizationStatus != .notDetermined { locate() } }
    }
    nonisolated func locationManager(_ m: CLLocationManager, didUpdateLocations l: [CLLocation]) {
        MainActor.assumeIsolated {
            guard wanted, let c = l.last?.coordinate else { return }
            wanted = false
            choose(Place(name: "Your location", lat: c.latitude, lon: c.longitude, here: true))
        }
    }
    nonisolated func locationManager(_ m: CLLocationManager, didFailWithError error: any Error) {
        MainActor.assumeIsolated { wanted = false; placeNote = "No location was found. Type a city instead." }
    }
}
