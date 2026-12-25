import UIKit
import UniformTypeIdentifiers

/// Sends a shared link to the app's add screen. Nothing is downloaded until the person confirms there.
final class ShareController: UIViewController {
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        Task { @MainActor in
            if let link = await sharedLink() {
                var target = URLComponents(string: "nasdownloads://add")!
                target.queryItems = [URLQueryItem(name: "link", value: link)]
                if let url = target.url { open(url) }
            }
            try? await Task.sleep(for: .milliseconds(300))
            extensionContext?.completeRequest(returningItems: nil)
        }
    }

    private func sharedLink() async -> String? {
        let providers = (extensionContext?.inputItems as? [NSExtensionItem] ?? []).flatMap { $0.attachments ?? [] }
        for provider in providers where provider.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
            if let url = try? await provider.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL, !url.isFileURL { return url.absoluteString }
        }
        for provider in providers where provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
            if let text = try? await provider.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String,
               let link = text.split(whereSeparator: \.isWhitespace).first(where: { $0.lowercased().hasPrefix("magnet:") || $0.lowercased().hasPrefix("http") }) { return String(link) }
        }
        return nil
    }

    /// A share button cannot open its own app directly, so this asks the host's application object to do it.
    private func open(_ url: URL) {
        typealias Open = @convention(c) (AnyObject, Selector, NSURL, NSDictionary, AnyObject?) -> Void
        let selector = NSSelectorFromString("openURL:options:completionHandler:")
        var next: UIResponder? = self
        while let responder = next {
            if responder is UIApplication, responder.responds(to: selector), let method = responder.method(for: selector) {
                unsafeBitCast(method, to: Open.self)(responder, selector, url as NSURL, NSDictionary(), nil)
                return
            }
            next = responder.next
        }
    }
}
