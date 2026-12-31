import SwiftUI
import UIKit
import WebKit

/// Hosts the app's screens and gives them the few things a web page cannot do:
/// talk to the NAS, use the Keychain, and receive magnet links and torrent files.
@MainActor
final class Shell: NSObject, ObservableObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate, WKUIDelegate {
    private let client = NASClient()
    private var ready = false
    private var waiting: [[String: Any]] = []
    private let finder = NASFinder()
    private lazy var files = FileMover(client: client) { [weak self] in self?.deliver($0) }
    private lazy var player = NASPlayer(client: client)
    private lazy var pictures = PictureScheme(client: client)
    private lazy var browser = BrowserController { [weak self] in self?.deliver($0) }

    lazy var webView: WKWebView = {
        let config = WKWebViewConfiguration()
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "nas")
        config.setURLSchemeHandler(pictures, forURLScheme: "nasfile")
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = self
        view.uiDelegate = self
        view.isOpaque = false
        view.backgroundColor = Palette.ground
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.allowsLinkPreview = false
        load(view)
        return view
    }()

    #if DEBUG
    /// Launch options used only by the automatic tests in the simulator.
    private static func hidden(_ key: String) -> String? {
        UserDefaults.standard.string(forKey: key).flatMap { Data(base64Encoded: $0) }.map { String(decoding: $0, as: UTF8.self) }
    }
    #endif

    private func load(_ view: WKWebView) {
        guard let folder = Bundle.main.url(forResource: "web", withExtension: nil) else { return }
        view.loadFileURL(folder.appendingPathComponent("index.html"), allowingReadAccessTo: folder)
    }

    // MARK: Requests from the screens

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.isFileURL == true,
              let body = message.body as? [String: Any], let op = body["op"] as? String else {
            return (nil, "Bad request")
        }
        switch op {
        case "http":
            return (await client.send(body), nil)
        case "load":
            let options = UserDefaults.standard
            var saved = Keychain.read("profile")
            if let saved { Keychain.write("profile", saved) }
            #if DEBUG
            if let test = Self.hidden("profile64") { saved = test }
            #endif
            return (["value": saved ?? "", "demo": ProcessInfo.processInfo.arguments.contains("-demo"), "live": LiveProgress.available,
                     "view": options.string(forKey: "view") ?? "", "page": options.string(forKey: "page") ?? ""] as [String: Any], nil)
        case "save":
            let saved = Keychain.write("profile", body["value"] as? String ?? "")
            return saved ? ([String: Any](), nil) : (nil, "The iPhone Keychain could not save your sign-in.")
        case "forget":
            Keychain.delete("profile")
            client.forgetCertificates()
            FinishAlerts.forget()
            pictures.server = nil
            LiveProgress.stop()
            return ([String: Any](), nil)
        case "trust":
            if let host = body["host"] as? String, let print = body["fingerprint"] as? String { client.trust(host: host, fingerprint: print) }
            return ([String: Any](), nil)
        case "paste":
            return (["text": UIPasteboard.general.string ?? ""], nil)
        case "copy":
            UIPasteboard.general.string = body["text"] as? String
            return ([String: Any](), nil)
        case "tap":
            feel(body["kind"] as? String ?? "light")
            return ([String: Any](), nil)
        case "session":
            pictures.server = PictureScheme.Server(base: body["base"] as? String ?? "", sid: body["sid"] as? String ?? "", token: body["token"] as? String ?? "")
            return ([String: Any](), nil)
        case "look":
            let style: UIUserInterfaceStyle = ["light": .light, "dark": .dark][body["mode"] as? String ?? ""] ?? .unspecified
            webView.window?.overrideUserInterfaceStyle = style
            return ([String: Any](), nil)
        case "pick":
            return (["files": await files.pick(photos: body["kind"] as? String == "photos", from: top)], nil)
        case "upload":
            return (await files.upload(body), nil)
        case "fetch":
            return (await files.fetch(body), nil)
        case "cancel":
            files.cancel(body["id"] as? String ?? "")
            return ([String: Any](), nil)
        case "drop":
            files.drop(body["token"] as? String ?? "")
            return ([String: Any](), nil)
        case "preview":
            files.preview(body["token"] as? String ?? "", from: top)
            return ([String: Any](), nil)
        case "share":
            if let text = body["text"] as? String { files.share([text], from: top) } else { files.share(token: body["token"] as? String ?? "", from: top) }
            return ([String: Any](), nil)
        case "play":
            return (player.play(body, from: top), nil)
        case "openIn":
            return (["ok": await openElsewhere(body["app"] as? String ?? "", body["url"] as? String ?? "")], nil)
        case "browse":
            showBrowser((body["url"] as? String).flatMap(URL.init(string:)))
            return ([String: Any](), nil)
        case "scan":
            return (["found": await finder.find()], nil)
        case "allowAlerts":
            return (["ok": await FinishAlerts.askPermission()], nil)
        case "notify":
            FinishAlerts.show(id: body["id"] as? String ?? "", title: body["title"] as? String ?? "", body: body["body"] as? String ?? "")
            return ([String: Any](), nil)
        case "watch":
            FinishAlerts.watch(on: body["on"] as? Bool ?? false, health: body["health"] as? Bool ?? false, bases: body["bases"] as? [String] ?? [], tasks: body["tasks"] as? [[String: Any]] ?? [])
            return ([String: Any](), nil)
        case "live":
            LiveProgress.update(body)
            return ([String: Any](), nil)
        case "ready":
            ready = true
            let queued = waiting
            waiting = []
            queued.forEach(deliver)
            #if DEBUG
            if let script = Self.hidden("script64") { webView.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { print("script:", $0) } }
            #endif
            return ([String: Any](), nil)
        default:
            return (nil, "Unknown request")
        }
    }

    private var top: UIViewController? {
        var front = webView.window?.rootViewController
        while let next = front?.presentedViewController, !next.isBeingDismissed { front = next }
        return front
    }

    private func feel(_ kind: String) {
        switch kind {
        case "select": UISelectionFeedbackGenerator().selectionChanged()
        case "medium": UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        case "done": UINotificationFeedbackGenerator().notificationOccurred(.success)
        default: UIImpactFeedbackGenerator(style: .light).impactOccurred()
        }
    }

    /// Hands a video to an app that can play it. Only runs when the person picks that app.
    private func openElsewhere(_ app: String, _ link: String) async -> Bool {
        var target = URLComponents()
        target.scheme = app == "vlc" ? "vlc-x-callback" : "infuse"
        target.host = "x-callback-url"
        target.path = app == "vlc" ? "/stream" : "/play"
        var safe = CharacterSet.alphanumerics
        safe.insert(charactersIn: "-._~")
        target.percentEncodedQuery = "url=" + (link.addingPercentEncoding(withAllowedCharacters: safe) ?? "")
        guard let url = target.url, UIApplication.shared.canOpenURL(url) else { return false }
        return await UIApplication.shared.open(url)
    }

    // MARK: Links and files opened from other apps

    func open(_ url: URL) {
        if url.isFileURL {
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            guard let data = try? Data(contentsOf: url), data.count < 20_000_000 else { return }
            let file: [String: Any] = ["name": url.lastPathComponent, "size": data.count, "data": data.base64EncodedString()]
            deliver(["file": file])
        } else if url.scheme?.lowercased() == "magnet" {
            deliver(["link": url.absoluteString])
        } else if url.scheme?.lowercased() == "drivebay", let link = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "link" })?.value {
            deliver(["link": String(link.prefix(20_000))])
        }
    }

    private func deliver(_ item: [String: Any]) {
        guard ready else {
            waiting.append(item)
            return
        }
        webView.callAsyncJavaScript("window.receive(item)", arguments: ["item": item], in: nil, in: .page, completionHandler: nil)
    }

    private func showBrowser(_ url: URL?) {
        guard let root = webView.window?.rootViewController, root.presentedViewController == nil else { return }
        if let url, ["http", "https"].contains(url.scheme?.lowercased()) { browser.load(url) }
        browser.modalPresentationStyle = .fullScreen
        root.present(browser, animated: true)
    }

    // MARK: Keep the view on the app's own screens

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        action.request.url?.isFileURL == true ? .allow : .cancel
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        ready = false
        load(webView)
    }
}

struct WebScreen: UIViewRepresentable {
    let shell: Shell
    func makeUIView(context: Context) -> WKWebView { shell.webView }
    func updateUIView(_ view: WKWebView, context: Context) {}
}
