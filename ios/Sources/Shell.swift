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

    lazy var webView: WKWebView = {
        let config = WKWebViewConfiguration()
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "nas")
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = self
        view.uiDelegate = self
        view.isOpaque = false
        view.backgroundColor = UIColor(red: 11 / 255, green: 16 / 255, blue: 32 / 255, alpha: 1)
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.allowsLinkPreview = false
        load(view)
        return view
    }()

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
            let demo = ProcessInfo.processInfo.arguments.contains("-demo")
            return (["value": Keychain.read("profile") ?? "", "demo": demo] as [String: Any], nil)
        case "save":
            let saved = Keychain.write("profile", body["value"] as? String ?? "")
            return saved ? ([String: Any](), nil) : (nil, "The iPhone Keychain could not save your sign-in.")
        case "forget":
            Keychain.delete("profile")
            client.forgetCertificates()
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
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
            return ([String: Any](), nil)
        case "ready":
            ready = true
            let queued = waiting
            waiting = []
            queued.forEach(deliver)
            return ([String: Any](), nil)
        default:
            return (nil, "Unknown request")
        }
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
        }
    }

    private func deliver(_ item: [String: Any]) {
        guard ready else {
            waiting.append(item)
            return
        }
        webView.callAsyncJavaScript("window.receive(item)", arguments: ["item": item], in: nil, in: .page, completionHandler: nil)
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
