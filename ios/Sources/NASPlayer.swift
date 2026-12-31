import AVFoundation
import AVKit
import UniformTypeIdentifiers

/// Streams a video or song from the NAS. The system player cannot use the app's sign-in
/// or a self-made certificate, so this fetches each piece it asks for and passes it on.
@MainActor
final class NASPlayer {
    private let client: NASClient
    private var feed: Feed?

    init(client: NASClient) { self.client = client }

    func play(_ body: [String: Any], from host: UIViewController?) -> [String: Any] {
        guard let host, let text = body["url"] as? String, let url = URL(string: text), let hidden = URL(string: "drivebay-play://file/" + UUID().uuidString) else { return ["error": "address", "message": "That could not be opened."] }
        let feed = Feed(url: url, headers: body["headers"] as? [String: String] ?? [:], name: body["name"] as? String ?? "", client: client)
        let asset = AVURLAsset(url: hidden)
        asset.resourceLoader.setDelegate(feed, queue: feed.queue)
        self.feed = feed
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
        try? AVAudioSession.sharedInstance().setActive(true)
        let screen = AVPlayerViewController()
        screen.player = AVPlayer(playerItem: AVPlayerItem(asset: asset))
        screen.allowsPictureInPicturePlayback = true
        host.present(screen, animated: true) { screen.player?.play() }
        return [:]
    }
}

private final class Feed: NSObject, AVAssetResourceLoaderDelegate, URLSessionDataDelegate, @unchecked Sendable {
    let queue = DispatchQueue(label: "drivebay.play")
    private let url: URL, headers: [String: String], type: String, client: NASClient
    private var session: URLSession!
    private var open: [Int: (task: URLSessionDataTask, ask: AVAssetResourceLoadingRequest)] = [:]

    init(url: URL, headers: [String: String], name: String, client: NASClient) {
        self.url = url
        self.headers = headers
        self.client = client
        type = UTType(filenameExtension: (name as NSString).pathExtension)?.identifier ?? UTType.mpeg4Movie.identifier
        super.init()
        let work = OperationQueue()
        work.underlyingQueue = queue
        work.maxConcurrentOperationCount = 1
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        session = URLSession(configuration: config, delegate: self, delegateQueue: work)
    }

    func resourceLoader(_ loader: AVAssetResourceLoader, shouldWaitForLoadingOfRequestedResource ask: AVAssetResourceLoadingRequest) -> Bool {
        var request = URLRequest(url: url, timeoutInterval: 30)
        for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
        if let part = ask.dataRequest {
            let end = part.requestsAllDataToEndOfResource ? "" : "\(part.requestedOffset + Int64(part.requestedLength) - 1)"
            request.setValue("bytes=\(part.requestedOffset)-\(end)", forHTTPHeaderField: "Range")
        } else {
            request.setValue("bytes=0-1", forHTTPHeaderField: "Range")
        }
        let task = session.dataTask(with: request)
        open[task.taskIdentifier] = (task, ask)
        task.resume()
        return true
    }

    func resourceLoader(_ loader: AVAssetResourceLoader, didCancel ask: AVAssetResourceLoadingRequest) {
        for (id, item) in open where item.ask === ask { item.task.cancel(); open[id] = nil }
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        guard let item = open[dataTask.taskIdentifier], let reply = response as? HTTPURLResponse, [200, 206].contains(reply.statusCode), reply.mimeType != "application/json",
              reply.statusCode == 206 || (item.ask.dataRequest?.requestedOffset ?? 0) == 0 else {
            open.removeValue(forKey: dataTask.taskIdentifier)?.ask.finishLoading(with: URLError(.badServerResponse))
            return completionHandler(.cancel)
        }
        if let info = item.ask.contentInformationRequest {
            let whole = reply.value(forHTTPHeaderField: "Content-Range")?.split(separator: "/").last.flatMap { Int64($0) }
            info.contentType = type
            info.contentLength = whole ?? reply.expectedContentLength
            info.isByteRangeAccessSupported = reply.statusCode == 206
        }
        completionHandler(.allow)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) { open[dataTask.taskIdentifier]?.ask.dataRequest?.respond(with: data) }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let item = open.removeValue(forKey: task.taskIdentifier) else { return }
        if let error { item.ask.finishLoading(with: error) } else { item.ask.finishLoading() }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didReceive challenge: URLAuthenticationChallenge, completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        let (answer, credential, _) = client.judge(challenge)
        completionHandler(answer, credential)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}
