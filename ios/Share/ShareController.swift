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

    private func open(_ url: URL) {
        var next: UIResponder? = self
        while let responder = next {
            if let app = responder as? UIApplication { return app.open(url, options: [:], completionHandler: nil) }
            next = responder.next
        }
    }
}
