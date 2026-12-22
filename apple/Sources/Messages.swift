import Foundation

/// What the web view sends (see src/appBridge.ts).
struct Catalog: Codable {
    struct Level: Codable, Identifiable { var index: Int; var name: String; var blurb: String; var id: Int { index } }
    struct Switch: Codable, Identifiable { var key: String; var name: String; var id: String { key } }
    struct Telescope: Codable, Identifiable { var key: String; var label: String; var id: String { key } }
    struct Picture: Codable, Identifiable, Hashable {
        var id: String, title: String, telescope: String, telescopeName: String, thumb: String, large: String
        var summary: String, credit: String, distance: String?, width: String?, taken: String?, pixels: String?, fromTelescope: Bool
    }
    struct Tour: Codable, Identifiable {
        var id: String, title: String, blurb: String, steps: [String], thumb: String?
        var ofPicture: Bool { id.hasPrefix("image:") }
    }
    var levels: [Level] = [], rates: [String] = [], switches: [Switch] = [], telescopes: [Telescope] = [], pictures: [Picture] = [], tours: [Tour] = []
}

/// What the menus show. Kept apart from the rest of the scene, which changes five times a second:
/// a menu rebuilt while it is open loses the tap that lands on it.
struct Dials: Equatable {
    var layers: [String] = [], scale = false, rate = 0, back = false, autoRate = true
    init() {}
    init(_ s: SceneState) { layers = s.layers.sorted(); scale = s.scale; rate = s.rate; back = s.back; autoRate = s.autoRate }
}

/// Something to try next: a tour, a way of looking, a place (see src/discover.ts). `icon` is a symbol name.
struct Idea: Codable, Identifiable, Equatable { var id: String, title: String, note: String, kind: String, icon: String, thumb: String? }

struct SceneState: Codable {
    struct Tour: Codable { var id: String, title: String, step: Int, count: Int, name: String, text: String, next: [Idea] = [] }
    struct Night: Codable { var place: String, alt: Double, az: Double, point: String }
    var level = 1, distance = "", focus = "earth", focusName: String?, found: String?, clock = "", ms: Double?
    var playing = true, rate = 0, looking = false, tour: Tour?, night: Night?, picture: String?, viewer: String?, pictureAlt: Double?
    var panel: String?, panelFull = false, clear = false, keepClock = false, scale = false, back = false, autoRate = true, loop = false, busy = false, filming = false, flight: [Double]?
    var suggest: [Idea] = [], welcomeShows: [String] = []
    var layers: [String] = [], quality = "medium", fps = 0, error: String?
}

struct Place: Codable, Equatable { var name: String, lat: Double, lon: Double; var here = false }
struct Hit: Codable, Identifiable { var label: String, kind: String, image: String?, idea: String?; var id: String { "\(kind):\(label)" } }
struct City: Codable, Hashable { var name: String, country: String, lat: Double, lon: Double }

struct Tonight: Codable {
    struct Span: Codable { var start: Double, end: Double }
    struct Body: Codable, Identifiable { var name: String, up: [Span], rise: Double?, set: Double?; var id: String { name } }
    struct Moon: Codable { var lit: Double, waxing: Bool, name: String, full: Double }
    struct Eclipse: Codable, Identifiable {
        var type: String, kind: String, peak: Double, here: Bool, lat: Double?, lon: Double?, covered: Double
        var id: Double { peak }
        var title: String { "\(kind == "annular" ? "Ring" : kind.capitalized) \(type) eclipse" }
    }
    var usual: Bool, start: Double, end: Double, dark: Double?, dawn: Double?, moon: Moon, bodies: [Body], eclipses: [Eclipse]
}

extension Double {
    /// Milliseconds since 1970, as the web view counts time.
    var date: Date { Date(timeIntervalSince1970: self / 1000) }
}
