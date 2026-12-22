import SwiftUI

/// Find anything by name and go there: planets, telescopes, stars, galaxies, pictures, and the tours and other things to do.
struct SearchView: View {
    @Environment(AppModel.self) private var model
    @FocusState private var typing: Bool
    var bottom: CGFloat = 0
    /// On a floating panel the list is only as tall as it needs, up to this.
    var limit: CGFloat?
    private static let ideas = ["Saturn", "Roman", "Orion", "Andromeda", "Betelgeuse", "TRAPPIST-1", "Sagittarius A*"]
    var body: some View {
        @Bindable var model = model
        VStack(alignment: .leading, spacing: 14) {
            Text("Search").font(.serif(34)).accessibilityAddTraits(.isHeader)
            SearchField(text: $model.query, prompt: "Planet, star, picture, tour").focused($typing)
                .onSubmit { if let h = model.hits.first { model.visit(h) } }
            if let limit { Fitted(limit: limit) { list } } else { ScrollView { list } }
        }
        .scrollDismissesKeyboard(.interactively)
        .padding([.horizontal, .top], 20)
        .onChange(of: model.query, initial: true) { model.find() }
    }
    private var list: some View {
        VStack(alignment: .leading, spacing: 0) {
            if model.query.isEmpty {
                row("Browse all places", "Planets, moons, comets, spacecraft") { typing = false; model.openPanel("explore") }.padding(.bottom, 14)
                if !model.scene.suggest.isEmpty {
                    Text("Things to try").font(.ui(13)).foregroundStyle(Color.soft).padding(.bottom, 4)
                    ForEach(model.scene.suggest) { i in row(i.title, i.kind) { typing = false; model.run(i.id) } }
                }
                Text("Or look for").font(.ui(13)).foregroundStyle(Color.soft).padding(.top, model.scene.suggest.isEmpty ? 0 : 18).padding(.bottom, 4)
                ForEach(Self.ideas, id: \.self) { i in row(i, nil) { model.query = i } }
            } else if model.hits.isEmpty { Text("Nothing by that name. Try a shorter word.").font(.ui(15)).foregroundStyle(Color.soft) }
            ForEach(model.hits) { h in row(h.label, h.kind) { typing = false; model.visit(h) } }
        }.padding(.bottom, bottom)
    }
    private func row(_ name: String, _ kind: String?, _ go: @escaping () -> Void) -> some View {
        Button(action: go) {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text(name).font(.ui(16))
                Spacer(minLength: 0)
                if let kind { Text(kind.capitalizedFirst).font(.ui(13)).foregroundStyle(Color.soft).multilineTextAlignment(.trailing) }
            }.lineLimit(2).frame(minHeight: 46).contentShape(.rect)
        }.buttonStyle(.plain).overlay(alignment: .bottom) { Rectangle().fill(.white.opacity(0.08)).frame(height: 1) }
    }
}
