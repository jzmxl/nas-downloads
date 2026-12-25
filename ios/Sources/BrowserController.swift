import UIKit
import WebKit

/// A small browser that hands magnet links and torrent files to the app instead of opening them.
final class BrowserController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, UITextFieldDelegate {
    private let deliver: ([String: Any]) -> Void
    private let web = WKWebView(frame: .zero)
    private let field = UITextField()
    private let progress = UIProgressView(progressViewStyle: .bar)
    private var watchers: [NSKeyValueObservation] = []
    private var downloads: [ObjectIdentifier: URL] = [:]
    private lazy var back = item("chevron.backward", "Back") { [weak self] in self?.web.goBack() }
    private lazy var forward = item("chevron.forward", "Forward") { [weak self] in self?.web.goForward() }
    private lazy var star = item("star", "Save this site") { [weak self] in self?.saveSite() }

    init(deliver: @escaping ([String: Any]) -> Void) {
        self.deliver = deliver
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { fatalError("Not used") }

    func load(_ url: URL) { web.load(URLRequest(url: url)) }

    override func viewDidLoad() {
        super.viewDidLoad()
        let navy = UIColor(red: 11 / 255, green: 16 / 255, blue: 32 / 255, alpha: 1)
        let blue = UIColor(red: 107 / 255, green: 151 / 255, blue: 1, alpha: 1)
        view.backgroundColor = navy
        view.tintColor = blue
        overrideUserInterfaceStyle = .dark

        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true

        field.delegate = self
        field.borderStyle = .roundedRect
        field.backgroundColor = UIColor(red: 21 / 255, green: 28 / 255, blue: 51 / 255, alpha: 1)
        field.keyboardType = .webSearch
        field.returnKeyType = .go
        field.autocapitalizationType = .none
        field.autocorrectionType = .no
        field.clearButtonMode = .whileEditing
        field.accessibilityLabel = "Address"
        field.font = .preferredFont(forTextStyle: .body)

        let done = UIButton(type: .system, primaryAction: UIAction(title: "Done") { [weak self] _ in self?.dismiss(animated: true) })
        done.titleLabel?.font = .preferredFont(forTextStyle: .headline)
        done.setContentCompressionResistancePriority(.required, for: .horizontal)
        done.setContentHuggingPriority(.required, for: .horizontal)
        let top = UIStackView(arrangedSubviews: [field, done])
        top.spacing = 12
        progress.tintColor = blue

        let bar = UIToolbar()
        let gap = { UIBarButtonItem(barButtonSystemItem: .flexibleSpace, target: nil, action: nil) }
        bar.items = [back, gap(), forward, gap(), star, gap(), item("arrow.clockwise", "Reload") { [weak self] in self?.web.reload() }]

        for part in [top, progress, web, bar] as [UIView] {
            part.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(part)
        }
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            top.topAnchor.constraint(equalTo: safe.topAnchor, constant: 6),
            top.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 12),
            top.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -16),
            top.heightAnchor.constraint(equalToConstant: 44),
            progress.topAnchor.constraint(equalTo: top.bottomAnchor, constant: 6),
            progress.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            progress.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            web.topAnchor.constraint(equalTo: progress.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            web.bottomAnchor.constraint(equalTo: bar.topAnchor),
            bar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            bar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            bar.bottomAnchor.constraint(equalTo: safe.bottomAnchor)
        ])
        watchers = [
            web.observe(\.estimatedProgress) { [weak self] web, _ in
                self?.progress.progress = Float(web.estimatedProgress)
                self?.progress.alpha = web.estimatedProgress < 1 ? 1 : 0
            },
            web.observe(\.url) { [weak self] web, _ in self?.refresh(web) },
            web.observe(\.canGoBack) { [weak self] web, _ in self?.refresh(web) },
            web.observe(\.canGoForward) { [weak self] web, _ in self?.refresh(web) }
        ]
        refresh(web)
    }

    private func item(_ symbol: String, _ name: String, _ action: @escaping () -> Void) -> UIBarButtonItem {
        let button = UIBarButtonItem(image: UIImage(systemName: symbol), primaryAction: UIAction { _ in action() })
        button.image = UIImage(systemName: symbol)
        button.accessibilityLabel = name
        return button
    }

    private func refresh(_ web: WKWebView) {
        back.isEnabled = web.canGoBack
        forward.isEnabled = web.canGoForward
        if !field.isEditing { field.text = web.url?.absoluteString }
        star.image = UIImage(systemName: "star")
        if let page = web.url?.absoluteString, isViewLoaded, view.window != nil { deliver(["page": page]) }
    }

    private func saveSite() {
        guard let url = web.url else { return }
        deliver(["site": ["name": web.title ?? "", "url": url.absoluteString]])
        star.image = UIImage(systemName: "star.fill")
    }

    private func hand(_ item: [String: Any]) {
        dismiss(animated: true) { [deliver] in deliver(item) }
    }

    private func tell(_ text: String) {
        let alert = UIAlertController(title: nil, message: text, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default))
        present(alert, animated: true)
    }

    // MARK: Address box

    func textFieldShouldReturn(_ box: UITextField) -> Bool {
        box.resignFirstResponder()
        let text = (box.text ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return true }
        if text.lowercased().hasPrefix("magnet:") {
            hand(["link": text])
        } else if text.lowercased().hasPrefix("http"), let url = URL(string: text), url.host != nil {
            load(url)
        } else if text.contains("."), !text.contains(" "), let url = URL(string: "https://" + text), url.host != nil {
            load(url)
        } else {
            var search = URLComponents(string: "https://duckduckgo.com/")!
            search.queryItems = [URLQueryItem(name: "q", value: text)]
            if let url = search.url { load(url) }
        }
        return true
    }

    // MARK: Links

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, let scheme = url.scheme?.lowercased() else { return decisionHandler(.cancel) }
        if ["magnet", "ed2k"].contains(scheme) {
            decisionHandler(.cancel)
            // Only a tap counts, so a page cannot open the add screen by itself.
            if action.navigationType == .linkActivated { hand(["link": url.absoluteString]) }
            return
        }
        if action.shouldPerformDownload { return decisionHandler(.download) }
        decisionHandler(["http", "https", "about", "blob", "data"].contains(scheme) ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping @MainActor (WKNavigationResponsePolicy) -> Void) {
        let reply = response.response
        let torrent = reply.mimeType == "application/x-bittorrent" || (reply.suggestedFilename ?? "").lowercased().hasSuffix(".torrent")
        if torrent { return decisionHandler(.download) }
        if response.canShowMIMEType { return decisionHandler(.allow) }
        decisionHandler(.cancel)
        if response.isForMainFrame, let url = reply.url, ["http", "https"].contains(url.scheme?.lowercased()) { hand(["link": url.absoluteString]) }
    }

    /// Links that ask for a new window open here. Pop-ups nobody tapped are ignored.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if action.navigationType == .linkActivated { webView.load(action.request) }
        return nil
    }

    // MARK: Torrent files

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping @MainActor (URL?) -> Void) {
        guard suggestedFilename.lowercased().hasSuffix(".torrent") || response.mimeType == "application/x-bittorrent", response.expectedContentLength < 20_000_000 else {
            completionHandler(nil)
            if let url = response.url, ["http", "https"].contains(url.scheme?.lowercased()) { hand(["link": url.absoluteString]) }
            return
        }
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let name = (suggestedFilename as NSString).lastPathComponent
        let file = folder.appendingPathComponent(name.lowercased().hasSuffix(".torrent") ? name : name + ".torrent")
        downloads[ObjectIdentifier(download)] = file
        completionHandler(file)
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let file = downloads.removeValue(forKey: ObjectIdentifier(download)) else { return }
        defer { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
        guard let data = try? Data(contentsOf: file), data.first == UInt8(ascii: "d") else { return tell("That was not a torrent file. The site may want you to sign in first.") }
        hand(["file": ["name": file.lastPathComponent, "size": data.count, "data": data.base64EncodedString()] as [String: Any]])
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if downloads.removeValue(forKey: ObjectIdentifier(download)) != nil { tell("The torrent file could not be downloaded.") }
    }
}
