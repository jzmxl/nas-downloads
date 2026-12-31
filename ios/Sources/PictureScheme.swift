import Foundation
import WebKit

/// Lets the screens show thumbnails and pictures straight from the NAS.
/// Only reads: anything but the thumbnail and download calls is refused.
@MainActor
final class PictureScheme: NSObject, WKURLSchemeHandler {
    struct Server { let base: String; let sid: String; let token: String }

    var server: Server?
    private let session: URLSession
    private let trust: TrustOnly
    private var running: [ObjectIdentifier: URLSessionDataTask] = [:]

    init(client: NASClient) {
        trust = TrustOnly(client: client)
        let config = URLSessionConfiguration.default
        config.httpShouldSetCookies = false
        config.httpCookieAcceptPolicy = .never
        config.httpMaximumConnectionsPerHost = 4
        config.urlCache = URLCache(memoryCapacity: 30_000_000, diskCapacity: 0)
        session = URLSession(configuration: config, delegate: trust, delegateQueue: nil)
        super.init()
    }

    func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
        guard let asked = task.request.url, let server, let parts = URLComponents(url: asked, resolvingAgainstBaseURL: false),
              let api = parts.queryItems?.first(where: { $0.name == "api" })?.value, ["SYNO.FileStation.Thumb", "SYNO.FileStation.Download"].contains(api),
              let url = URL(string: server.base + parts.percentEncodedPath + "?" + (parts.percentEncodedQuery ?? "")) else {
            return task.didFailWithError(URLError(.badURL))
        }
        var request = URLRequest(url: url, timeoutInterval: 30)
        request.setValue("id=" + server.sid, forHTTPHeaderField: "Cookie")
        if !server.token.isEmpty { request.setValue(server.token, forHTTPHeaderField: "X-SYNO-TOKEN") }
        let key = ObjectIdentifier(task)
        let load = session.dataTask(with: request) { [weak self] data, response, error in
            DispatchQueue.main.async {
                guard let self, self.running.removeValue(forKey: key) != nil else { return }
                let reply = response as? HTTPURLResponse
                let type = reply?.mimeType ?? ""
                guard let data, let reply, reply.statusCode == 200, type != "application/json", error == nil else { return task.didFailWithError(error ?? URLError(.cannotDecodeContentData)) }
                let kind = type.hasPrefix("image/") ? type : "image/jpeg"
                task.didReceive(HTTPURLResponse(url: asked, statusCode: 200, httpVersion: nil, headerFields: ["Content-Type": kind, "Content-Length": "\(data.count)", "Cache-Control": "max-age=600"])!)
                task.didReceive(data)
                task.didFinish()
            }
        }
        running[key] = load
        load.resume()
    }

    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {
        running.removeValue(forKey: ObjectIdentifier(task))?.cancel()
    }
}

/// Uses the certificates the person approved, and never follows a redirect.
final class TrustOnly: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    private let client: NASClient
    init(client: NASClient) { self.client = client }

    func urlSession(_ session: URLSession, task: URLSessionTask, didReceive challenge: URLAuthenticationChallenge, completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        let (answer, credential, _) = client.judge(challenge)
        completionHandler(answer, credential)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}
