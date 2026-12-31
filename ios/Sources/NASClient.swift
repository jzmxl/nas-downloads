import CryptoKit
import Foundation
import Security

/// Sends requests to the NAS. A certificate Apple cannot verify is refused
/// unless the person has approved that exact certificate for that address.
final class NASClient: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    struct Refusal { let host: String; let fingerprint: String; let changed: Bool }

    private let lock = NSLock()
    private var refusals: [Int: Refusal] = [:]
    private var approved: [String: String]
    private var session: URLSession!

    override init() {
        let saved = Keychain.read("certificates").flatMap { try? JSONDecoder().decode([String: String].self, from: Data($0.utf8)) }
        approved = saved ?? [:]
        super.init()
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        config.httpCookieAcceptPolicy = .never
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.waitsForConnectivity = false
        session = URLSession(configuration: config, delegate: self, delegateQueue: nil)
    }

    func trust(host: String, fingerprint: String) {
        lock.withLock { approved[host] = fingerprint }
        store()
    }

    func forgetCertificates() {
        lock.withLock { approved = [:] }
        store()
    }

    private func store() {
        let copy = lock.withLock { approved }
        if let data = try? JSONEncoder().encode(copy) { _ = Keychain.write("certificates", String(decoding: data, as: UTF8.self)) }
    }

    @MainActor
    func send(_ message: [String: Any]) async -> [String: Any] {
        guard let text = message["url"] as? String, let url = URL(string: text), let scheme = url.scheme?.lowercased(), ["http", "https"].contains(scheme) else {
            return ["error": "address", "message": "That address is not valid."]
        }
        var request = URLRequest(url: url, timeoutInterval: (message["timeout"] as? NSNumber)?.doubleValue ?? 15)
        request.httpMethod = "POST"
        for (name, value) in message["headers"] as? [String: String] ?? [:] { request.setValue(value, forHTTPHeaderField: name) }
        if let files = message["files"] as? [[String: Any]], !files.isEmpty {
            let boundary = "nas-" + UUID().uuidString
            request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
            request.httpBody = Self.multipart(fields: message["fields"] as? [[String]] ?? [], files: files, boundary: boundary)
        } else {
            request.setValue("application/x-www-form-urlencoded; charset=utf-8", forHTTPHeaderField: "Content-Type")
            request.httpBody = Data((message["body"] as? String ?? "").utf8)
        }
        return await perform(request)
    }

    private func perform(_ request: URLRequest) async -> [String: Any] {
        await withCheckedContinuation { continuation in
            let box = TaskBox()
            let task = session.dataTask(with: request) { [weak self] data, response, error in
                guard let self else { return continuation.resume(returning: ["error": "offline", "message": "Could not reach the NAS."]) }
                let refusal = self.lock.withLock { self.refusals.removeValue(forKey: box.id) }
                if let refusal {
                    return continuation.resume(returning: ["error": "cert", "host": refusal.host, "fingerprint": refusal.fingerprint, "changed": refusal.changed])
                }
                if let error { return continuation.resume(returning: ["error": "offline", "message": Self.explain(error)]) }
                let status = (response as? HTTPURLResponse)?.statusCode ?? 0
                continuation.resume(returning: ["status": status, "body": String(decoding: data ?? Data(), as: UTF8.self)])
            }
            box.id = task.taskIdentifier
            task.resume()
        }
    }

    private final class TaskBox: @unchecked Sendable { var id = 0 }

    private static func explain(_ error: Error) -> String {
        switch (error as? URLError)?.code {
        case .timedOut: return "The NAS did not answer in time. Check the address and that you are on the same network."
        case .cannotFindHost, .dnsLookupFailed: return "That address could not be found."
        case .cannotConnectToHost: return "Nothing answered at that address. Check the address and port."
        case .notConnectedToInternet: return "Your iPhone is offline, or Drivebay needs Local Network access in iPhone Settings."
        default: return "Could not reach the NAS. \(error.localizedDescription)"
        }
    }

    private static func multipart(fields: [[String]], files: [[String: Any]], boundary: String) -> Data {
        func clean(_ text: String) -> String {
            text.replacingOccurrences(of: "\"", with: "%22").replacingOccurrences(of: "\r", with: "").replacingOccurrences(of: "\n", with: "")
        }
        var body = Data()
        for field in fields where field.count == 2 {
            body.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(clean(field[0]))\"\r\n\r\n\(field[1])\r\n".utf8))
        }
        for file in files {
            guard let encoded = file["data"] as? String, let data = Data(base64Encoded: encoded) else { continue }
            let name = clean(file["name"] as? String ?? "file")
            let filename = clean(file["filename"] as? String ?? "download.torrent")
            body.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(name)\"; filename=\"\(filename)\"\r\nContent-Type: application/x-bittorrent\r\n\r\n".utf8))
            body.append(data)
            body.append(Data("\r\n".utf8))
        }
        body.append(Data("--\(boundary)--\r\n".utf8))
        return body
    }

    // MARK: Certificates

    func urlSession(_ session: URLSession, task: URLSessionTask, didReceive challenge: URLAuthenticationChallenge, completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        let (answer, credential, refusal) = judge(challenge)
        if let refusal { lock.withLock { refusals[task.taskIdentifier] = refusal } }
        completionHandler(answer, credential)
    }

    /// The one place that decides whether a server's certificate is acceptable.
    func judge(_ challenge: URLAuthenticationChallenge) -> (URLSession.AuthChallengeDisposition, URLCredential?, Refusal?) {
        let space = challenge.protectionSpace
        guard space.authenticationMethod == NSURLAuthenticationMethodServerTrust, let trust = space.serverTrust else { return (.performDefaultHandling, nil, nil) }
        if SecTrustEvaluateWithError(trust, nil) { return (.useCredential, URLCredential(trust: trust), nil) }
        guard let chain = SecTrustCopyCertificateChain(trust) as? [SecCertificate], let leaf = chain.first else { return (.cancelAuthenticationChallenge, nil, nil) }
        let digest = SHA256.hash(data: SecCertificateCopyData(leaf) as Data)
        let fingerprint = digest.map { String(format: "%02X", $0) }.joined(separator: ":")
        let host = "\(space.host):\(space.port)"
        let known = lock.withLock { approved[host] }
        if known == fingerprint { return (.useCredential, URLCredential(trust: trust), nil) }
        return (.cancelAuthenticationChallenge, nil, Refusal(host: host, fingerprint: fingerprint, changed: known != nil))
    }

    /// Never carry a sign-in to a different server or down to an unencrypted one.
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}
