import Foundation
import UniformTypeIdentifiers
import WebKit

/// Answers the web view from the files inside the app. Only the deepest levels of a few Roman pictures,
/// which are not in the app, are fetched from the public site.
final class WebFiles: NSObject, WKURLSchemeHandler {
    static let scheme = "cosmic"
    /// The page the view opens. `-startLink "<view link>"` on the command line opens a shared view, for screenshots.
    static let home: URL = {
        let link = UserDefaults.standard.string(forKey: "startLink").map { "#" + $0 } ?? ""
        return URL(string: "cosmic://app/index.html?app=1" + link) ?? URL(string: "cosmic://app/index.html?app=1")!
    }()
    static let root = Bundle.main.url(forResource: "Web", withExtension: nil)!
    static let live = "https://cosmic-sightlines.shakaibtariq.workers.dev"

    private let queue = DispatchQueue(label: "web-files", qos: .userInitiated, attributes: .concurrent)
    private var running = Set<ObjectIdentifier>() // main thread only
    private var fetches: [ObjectIdentifier: URLSessionDataTask] = [:]

    func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
        let id = ObjectIdentifier(task), url = task.request.url!, path = url.path(percentEncoded: false)
        running.insert(id)
        if path.hasPrefix("/stsci-tiles/"), let remote = URL(string: Self.live + url.path()) {
            let fetch = URLSession.shared.dataTask(with: remote) { data, response, error in
                let http = response as? HTTPURLResponse
                self.finish(task, id, url, data ?? Data(), status: error == nil ? http?.statusCode ?? 502 : 504, mime: http?.mimeType ?? "image/jpeg")
            }
            fetches[id] = fetch
            fetch.resume()
            return
        }
        queue.async {
            let file = Self.root.appending(path: path).standardizedFileURL
            let inside = file.path.hasPrefix(Self.root.standardizedFileURL.path + "/")
            let data = inside ? try? Data(contentsOf: file, options: .mappedIfSafe) : nil
            self.finish(task, id, url, data ?? Data(), status: data == nil ? 404 : 200, mime: Self.mime(file.pathExtension))
        }
    }

    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {
        let id = ObjectIdentifier(task)
        running.remove(id)
        fetches.removeValue(forKey: id)?.cancel()
    }

    /// A task that was stopped must never be answered, and stopping happens on the main thread, so answering does too.
    private func finish(_ task: any WKURLSchemeTask, _ id: ObjectIdentifier, _ url: URL, _ data: Data, status: Int, mime: String) {
        DispatchQueue.main.async {
            guard self.running.remove(id) != nil else { return }
            self.fetches[id] = nil
            let head = ["Content-Type": mime, "Content-Length": "\(data.count)", "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff"]
            task.didReceive(HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: head)!)
            task.didReceive(data)
            task.didFinish()
        }
    }

    private static func mime(_ ext: String) -> String {
        switch ext.lowercased() {
        case "js", "mjs": "text/javascript"
        case "wasm": "application/wasm"
        case "html": "text/html; charset=utf-8"
        case "css": "text/css; charset=utf-8"
        case "json": "application/json"
        case "glb": "model/gltf-binary"
        case "svg": "image/svg+xml"
        default: UTType(filenameExtension: ext)?.preferredMIMEType ?? "application/octet-stream"
        }
    }

    /// A picture in the app, from its address in the web view ("/images/name_thumb.jpg").
    static func file(_ address: String) -> URL { root.appending(path: address) }
}
