import SwiftUI

extension Color {
    static let gold = Color(red: 0xf1 / 255, green: 0xd9 / 255, blue: 0xa7 / 255)
    static let ink = Color(red: 0x14 / 255, green: 0x10 / 255, blue: 0x0a / 255)
    static let night = Color(red: 0x04 / 255, green: 0x06 / 255, blue: 0x0a / 255)
    static let panel = Color(red: 0x08 / 255, green: 0x0b / 255, blue: 0x11 / 255)
    static let soft = Color(red: 0xb4 / 255, green: 0xba / 255, blue: 0xc6 / 255)
}

extension Font {
    static func serif(_ size: CGFloat, relativeTo style: TextStyle = .title) -> Font { .system(size: scaled(size, style), weight: .regular, design: .serif) }
    static func ui(_ size: CGFloat, _ weight: Weight = .regular) -> Font { .system(size: scaled(size, .body), weight: weight) }
    /// Follows the reader's text size, up to a third larger, so the panels still leave room for the view.
    private static func scaled(_ size: CGFloat, _ style: TextStyle) -> CGFloat {
        #if os(iOS)
        min(size * 1.35, UIFontMetrics.default.scaledValue(for: size))
        #else
        size
        #endif
    }
}

extension View {
    /// The dark glass every panel over the view is made of.
    func glass(_ radius: CGFloat, dark: Double = 0.62) -> some View {
        #if os(macOS)
        // Glass loses its tint in a window that is not in front, and the words would fade into a bright sky.
        background(Color.panel.opacity(dark * 0.7), in: .rect(cornerRadius: radius, style: .continuous))
            .glassEffect(.regular.tint(Color.panel.opacity(dark)), in: .rect(cornerRadius: radius, style: .continuous))
        #else
        glassEffect(.regular.tint(Color.panel.opacity(dark)), in: .rect(cornerRadius: radius, style: .continuous))
        #endif
    }
    func card(_ radius: CGFloat = 22) -> some View {
        background(Color.white.opacity(0.05), in: .rect(cornerRadius: radius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: radius, style: .continuous).strokeBorder(.white.opacity(0.1)))
    }
}

#if os(macOS)
let controlHeight: CGFloat = 38
#else
let controlHeight: CGFloat = 48
#endif

struct GoldButton: ButtonStyle {
    var height = controlHeight
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.ui(height > 40 ? 15 : 13, .semibold))
            .frame(maxWidth: .infinity, minHeight: height)
            .foregroundStyle(Color.ink)
            .background(Color.gold.opacity(configuration.isPressed ? 0.75 : 1), in: .capsule)
            .contentShape(.capsule)
    }
}
struct LineButton: ButtonStyle {
    var height = controlHeight
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.ui(height > 40 ? 15 : 13, .medium))
            .frame(maxWidth: .infinity, minHeight: height)
            .background(.white.opacity(configuration.isPressed ? 0.16 : 0.06), in: .capsule)
            .overlay(Capsule().strokeBorder(.white.opacity(0.24)))
            .contentShape(.capsule)
    }
}

/// A round button with one symbol. The name is what VoiceOver reads and what the Mac shows on hover.
struct RoundButton: View {
    var icon: String, name: String, action: () -> Void
    init(_ icon: String, _ name: String, action: @escaping () -> Void) { self.icon = icon; self.name = name; self.action = action }
    var body: some View {
        Button(action: action) { RoundIcon(icon) }.buttonStyle(.plain).accessibilityLabel(name).help(name)
    }
}
struct RoundIcon: View {
    var icon: String
    init(_ icon: String) { self.icon = icon }
    var body: some View {
        Image(systemName: icon).font(.system(size: 16, weight: .medium)).frame(width: 44, height: 44).contentShape(.circle).glassEffect(.regular.tint(Color.panel.opacity(0.62)).interactive(), in: .circle)
    }
}

struct Fact: View {
    var name: String, value: String
    init(_ name: String, _ value: String) { self.name = name; self.value = value }
    var body: some View {
        VStack(spacing: 0) {
            Divider().overlay(.white.opacity(0.12))
            HStack(alignment: .firstTextBaseline) {
                Text(name).foregroundStyle(Color.soft)
                Spacer(minLength: 12)
                Text(value).multilineTextAlignment(.trailing)
            }.font(.ui(13)).padding(.vertical, 9)
        }.accessibilityElement(children: .combine)
    }
}

/// A picture from the app's own files, decoded once at about the size it is shown.
struct Shot: View {
    var address: String?
    var size: CGFloat = 400
    @State private var image: CGImage?
    private static let kept = NSCache<NSString, CGImage>()
    var body: some View {
        Color.white.opacity(0.04)
            .overlay { if let image { Image(decorative: image, scale: 1).resizable().scaledToFill() } }
            .clipped()
            .task(id: address) {
                guard let address else { return }
                let key = "\(address)@\(size)" as NSString
                if let hit = Self.kept.object(forKey: key) { image = hit; return }
                let px = size, url = WebFiles.file(address)
                let made = await Task.detached(priority: .userInitiated) { () -> CGImage? in
                    guard let src = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
                    return CGImageSourceCreateThumbnailAtIndex(src, 0, [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: px] as CFDictionary)
                }.value
                if let made { Self.kept.setObject(made, forKey: key) }
                image = made
            }
    }
}

/// As tall as what is in it, up to a limit; beyond that it scrolls.
struct Fitted<Content: View>: View {
    var limit: CGFloat
    @ViewBuilder var content: Content
    @State private var height: CGFloat = 200
    var body: some View {
        ScrollView { content.onGeometryChange(for: CGFloat.self) { $0.size.height } action: { height = $0 } }
            .scrollBounceBehavior(.basedOnSize).frame(height: min(height, limit))
    }
}
