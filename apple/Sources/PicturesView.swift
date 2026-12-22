import SwiftUI

struct PicturesView: View {
    @Environment(AppModel.self) private var model
    @State private var only: String?
    @State private var text = ""
    @State private var searching = false
    @FocusState private var typing: Bool
    var bottom: CGFloat = 0
    private var shown: [Catalog.Picture] {
        model.catalog.pictures.filter { (only == nil || $0.telescope == only) && (text.isEmpty || $0.title.localizedStandardContains(text) || $0.summary.localizedStandardContains(text)) }
    }
    var body: some View {
        let plain = only == nil && text.isEmpty
        let first = plain ? shown.first { $0.telescope == "Roman" } : nil
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 16) {
                HStack {
                    Text("Pictures").font(.serif(34)).accessibilityAddTraits(.isHeader)
                    Spacer()
                    RoundButton(searching ? "xmark" : "magnifyingglass", searching ? "Close search" : "Search pictures") { searching.toggle(); text = ""; typing = searching }
                }
                if searching { SearchField(text: $text, prompt: "Nebula, galaxy, name").focused($typing) }
                ScrollView(.horizontal) {
                    HStack(spacing: 8) {
                        chip("All", nil, model.catalog.pictures.count)
                        ForEach(model.catalog.telescopes) { t in chip(t.label, t.key, model.catalog.pictures.count { $0.telescope == t.key }) }
                    }
                }.scrollIndicators(.hidden).contentMargins(.horizontal, 20, for: .scrollContent).padding(.horizontal, -20)
                if let first {
                    Button { model.open(first) } label: {
                        Shot(address: first.large, size: 1200).frame(height: 220)
                            .overlay(alignment: .bottomLeading) {
                                VStack(alignment: .leading, spacing: 2) { Text("Roman’s first images").font(.ui(13)).foregroundStyle(Color.gold); Text(first.title).font(.serif(24)) }
                                    .padding(16).frame(maxWidth: .infinity, alignment: .leading)
                                    .background(LinearGradient(colors: [.clear, .night.opacity(0.9)], startPoint: .top, endPoint: .bottom))
                            }.clipShape(.rect(cornerRadius: 22))
                    }.buttonStyle(.plain)
                }
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 150, maximum: 260), spacing: 14, alignment: .top)], spacing: 18) {
                    ForEach(shown.filter { $0.id != first?.id }) { p in
                        Button { model.open(p) } label: {
                            VStack(alignment: .leading, spacing: 2) {
                                Shot(address: p.thumb, size: 520).frame(height: 136).clipShape(.rect(cornerRadius: 16))
                                Text(p.title).font(.serif(16)).lineLimit(2).padding(.top, 6)
                                Text(p.telescopeName).font(.ui(13)).foregroundStyle(Color.soft)
                            }.multilineTextAlignment(.leading).contentShape(.rect)
                        }.buttonStyle(.plain)
                    }
                }
                if shown.isEmpty { Text("No picture matches. Try a shorter word.").font(.ui(15)).foregroundStyle(Color.soft) }
            }.padding(20).padding(.bottom, bottom)
        }
    }
    private func chip(_ name: String, _ key: String?, _ n: Int) -> some View {
        Button { only = key } label: {
            Text("\(name) \(n)").font(.ui(14, .medium)).padding(.horizontal, 16).frame(height: 44)
                .foregroundStyle(only == key ? Color.ink : .white)
                .background(only == key ? Color.gold : .white.opacity(0.06), in: .capsule)
        }.buttonStyle(.plain).accessibilityAddTraits(only == key ? .isSelected : [])
    }
}

struct SearchField: View {
    @Binding var text: String
    var prompt: String
    var body: some View {
        HStack {
            Image(systemName: "magnifyingglass").foregroundStyle(Color.soft)
            TextField(prompt, text: $text).textFieldStyle(.plain).font(.ui(16)).autocorrectionDisabled()
        }.padding(.horizontal, 16).frame(height: 46).background(.white.opacity(0.08), in: .capsule)
    }
}

/// The chosen picture: what it shows, how far and how wide, and the ways to look at it.
struct PictureCard: View {
    @Environment(AppModel.self) private var model
    /// Another telescope's picture of the same sky, to put beside this one.
    private var beside: Idea? { model.scene.suggest.first { $0.id.hasPrefix("compare:\(model.scene.picture ?? ""):") } }
    var body: some View {
        if let p = model.picture {
            VStack(alignment: .leading, spacing: 12) {
                Text(p.title).font(.serif(26)).accessibilityAddTraits(.isHeader)
                if !p.summary.isEmpty { Text(p.summary).font(.ui(15)).lineSpacing(3).foregroundStyle(Color(white: 0.89)).fixedSize(horizontal: false, vertical: true) }
                VStack(spacing: 0) {
                    if let d = p.distance { Fact("Distance", d) }
                    if let w = p.width { Fact("Width of the picture", w) }
                    if let t = p.taken { Fact("Taken", "\(t), \(p.telescopeName)") } else { Fact("Telescope", p.telescopeName) }
                    if let px = p.pixels { Fact("Full size", px) }
                }
                if p.pixels != nil { Button("Open the full picture") { model.send("viewer", ["id": p.id]) }.buttonStyle(GoldButton()) }
                HStack(spacing: 10) {
                    Button("In the sky") { model.send("picture", ["id": p.id]) }.buttonStyle(LineButton())
                    if p.fromTelescope { Button("From \(p.telescopeName)") { model.send("fromTelescope", ["id": p.id]) }.buttonStyle(LineButton()) }
                }
                if model.catalog.tours.contains(where: { $0.id == "image:\(p.id)" }) || beside != nil {
                    HStack(spacing: 10) {
                        if model.catalog.tours.contains(where: { $0.id == "image:\(p.id)" }) { Button("Guided tour") { model.run("tour:image:\(p.id)") }.buttonStyle(LineButton()) }
                        if let beside { Button(beside.title) { model.run(beside.id) }.buttonStyle(LineButton()) }
                    }
                }
                Text("Credit: \(p.credit)").font(.ui(12)).foregroundStyle(Color.soft).fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}
