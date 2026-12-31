import PhotosUI
import QuickLook
import UIKit
import UniformTypeIdentifiers

/// Uploads from the phone and downloads to it, with progress, plus the system
/// pickers, previews and share sheet that go with them.
@MainActor
final class FileMover: NSObject {
    private let client: NASClient
    private let deliver: ([String: Any]) -> Void
    private lazy var wire = Wire(client: client) { [weak self] id, done, total in
        Task { @MainActor in self?.deliver(["xfer": ["id": id, "done": done, "total": total] as [String: Any]]) }
    }
    private var held: [String: URL] = [:]
    private var tasks: [String: URLSessionTask] = [:]
    private var choosing: CheckedContinuation<[[String: Any]], Never>?
    private var previewing: URL?

    init(client: NASClient, deliver: @escaping ([String: Any]) -> Void) {
        self.client = client
        self.deliver = deliver
        super.init()
        try? FileManager.default.removeItem(at: Self.shelf)
    }

    private static var shelf: URL { FileManager.default.temporaryDirectory.appendingPathComponent("moving") }

    private static func spot(_ name: String) throws -> URL {
        let folder = shelf.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let clean = name.replacingOccurrences(of: "/", with: "-")
        return folder.appendingPathComponent(clean.isEmpty || clean == "." || clean == ".." ? "File" : clean)
    }

    private func hold(_ url: URL) -> [String: Any] {
        let token = UUID().uuidString
        held[token] = url
        let size = (try? FileManager.default.attributesOfItem(atPath: url.path)[.size] as? NSNumber)?.int64Value ?? 0
        return ["token": token, "name": url.lastPathComponent, "size": size]
    }

    func drop(_ token: String) {
        if let url = held.removeValue(forKey: token) { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
    }

    func cancel(_ id: String) { tasks[id]?.cancel() }

    // MARK: Moving

    private func request(_ body: [String: Any]) -> URLRequest? {
        guard let text = body["url"] as? String, let url = URL(string: text), ["http", "https"].contains(url.scheme?.lowercased()) else { return nil }
        var request = URLRequest(url: url, timeoutInterval: 60)
        request.httpMethod = "POST"
        for (name, value) in body["headers"] as? [String: String] ?? [:] { request.setValue(value, forHTTPHeaderField: name) }
        return request
    }

    func fetch(_ body: [String: Any]) async -> [String: Any] {
        guard var request = request(body), let id = body["id"] as? String, let target = try? Self.spot(body["name"] as? String ?? "File") else { return ["error": "address", "message": "That address is not valid."] }
        request.setValue("application/x-www-form-urlencoded; charset=utf-8", forHTTPHeaderField: "Content-Type")
        request.httpBody = Data((body["body"] as? String ?? "").utf8)
        let answer = await wire.download(request, id: id, to: target) { self.tasks[id] = $0 }
        tasks[id] = nil
        if let problem = answer { return ["error": "fetch", "message": problem] }
        return hold(target)
    }

    func upload(_ body: [String: Any]) async -> [String: Any] {
        guard var request = request(body), let id = body["id"] as? String, let token = body["token"] as? String, let file = held[token] else { return ["error": "file", "message": "That file is no longer on this iPhone."] }
        let boundary = "bay-" + UUID().uuidString
        request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
        let fields = body["fields"] as? [[String]] ?? [], name = body["name"] as? String ?? file.lastPathComponent
        let packed = await Task.detached(priority: .userInitiated) { try? Self.pack(file, name: name, fields: fields, boundary: boundary) }.value
        guard let packed else { return ["error": "space", "message": "There is not enough free space on this iPhone to send that."] }
        let answer = await wire.upload(request, id: id, from: packed) { self.tasks[id] = $0 }
        tasks[id] = nil
        try? FileManager.default.removeItem(at: packed.deletingLastPathComponent())
        drop(token)
        return answer
    }

    /// Writes the form the NAS expects to disk, so large videos never sit in memory.
    private nonisolated static func pack(_ file: URL, name: String, fields: [[String]], boundary: String) throws -> URL {
        func clean(_ text: String) -> String { text.replacingOccurrences(of: "\"", with: "%22").replacingOccurrences(of: "\r", with: "").replacingOccurrences(of: "\n", with: "") }
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("moving").appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let target = folder.appendingPathComponent("form")
        guard FileManager.default.createFile(atPath: target.path, contents: nil) else { throw CocoaError(.fileWriteOutOfSpace) }
        let out = try FileHandle(forWritingTo: target), source = try FileHandle(forReadingFrom: file)
        defer { try? out.close(); try? source.close() }
        for field in fields where field.count == 2 { try out.write(contentsOf: Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(clean(field[0]))\"\r\n\r\n\(field[1])\r\n".utf8)) }
        try out.write(contentsOf: Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"\(clean(name))\"\r\nContent-Type: application/octet-stream\r\n\r\n".utf8))
        while let part = try source.read(upToCount: 4_000_000), !part.isEmpty { try out.write(contentsOf: part) }
        try out.write(contentsOf: Data("\r\n--\(boundary)--\r\n".utf8))
        return target
    }

    // MARK: Choosing what to upload

    func pick(photos: Bool, from host: UIViewController?) async -> [[String: Any]] {
        #if DEBUG
        if let name = UserDefaults.standard.string(forKey: "fakepick"), let url = try? Self.spot(name) {
            try? Data(repeating: 65, count: 2_500_000).write(to: url)
            return [hold(url)]
        }
        #endif
        guard let host, choosing == nil else { return [] }
        return await withCheckedContinuation { next in
            choosing = next
            if photos {
                var config = PHPickerConfiguration()
                config.selectionLimit = 0
                config.preferredAssetRepresentationMode = .current
                let picker = PHPickerViewController(configuration: config)
                picker.delegate = self
                picker.presentationController?.delegate = self
                host.present(picker, animated: true)
            } else {
                let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.item], asCopy: true)
                picker.allowsMultipleSelection = true
                picker.delegate = self
                host.present(picker, animated: true)
            }
        }
    }

    private func chose(_ urls: [URL]) {
        let next = choosing
        choosing = nil
        next?.resume(returning: urls.map(hold))
    }

    // MARK: Showing and sharing

    func preview(_ token: String, from host: UIViewController?) {
        guard let url = held[token], let host else { return }
        guard QLPreviewController.canPreview(url as NSURL) else { return share(token: token, from: host) }
        previewing = url
        let viewer = QLPreviewController()
        viewer.dataSource = self
        host.present(viewer, animated: true)
    }

    func share(token: String, from host: UIViewController?) {
        guard let url = held[token] else { return }
        share([url], from: host)
    }

    func share(_ items: [Any], from host: UIViewController?) {
        guard let host else { return }
        let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = host.view
        sheet.popoverPresentationController?.sourceRect = CGRect(x: host.view.bounds.midX, y: host.view.bounds.maxY - 80, width: 1, height: 1)
        host.present(sheet, animated: true)
    }
}

extension FileMover: PHPickerViewControllerDelegate, UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate, QLPreviewControllerDataSource {
    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        Task {
            var found: [URL] = []
            for result in results { if let url = await Self.copy(result.itemProvider) { found.append(url) } }
            chose(found)
        }
    }

    private nonisolated static func copy(_ item: NSItemProvider) async -> URL? {
        let kinds = item.registeredTypeIdentifiers
        guard let kind = kinds.first(where: { UTType($0)?.conforms(to: .movie) == true }) ?? kinds.first(where: { UTType($0)?.conforms(to: .image) == true }) ?? kinds.first else { return nil }
        return await withCheckedContinuation { next in
            _ = item.loadFileRepresentation(forTypeIdentifier: kind) { url, _ in
                // The original disappears when this returns, so take a copy now.
                let folder = FileManager.default.temporaryDirectory.appendingPathComponent("moving").appendingPathComponent(UUID().uuidString)
                guard let url, (try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)) != nil else { return next.resume(returning: nil) }
                let target = folder.appendingPathComponent(url.lastPathComponent)
                next.resume(returning: (try? FileManager.default.copyItem(at: url, to: target)) == nil ? nil : target)
            }
        }
    }

    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) { chose([]) }
    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { chose([]) }
    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        chose(urls.compactMap { url in
            guard let target = try? Self.spot(url.lastPathComponent), (try? FileManager.default.moveItem(at: url, to: target)) != nil else { return nil }
            return target
        })
    }

    func numberOfPreviewItems(in controller: QLPreviewController) -> Int { previewing == nil ? 0 : 1 }
    func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> any QLPreviewItem { (previewing ?? URL(fileURLWithPath: "/")) as NSURL }
}

/// The network side of moving files.
final class Wire: NSObject, URLSessionDownloadDelegate, URLSessionDataDelegate, @unchecked Sendable {
    private struct Job { let id: String; let target: URL?; var reply = Data(); var problem: String?; let finish: (Job, URLResponse?, Error?) -> Void }

    private let client: NASClient
    private let progress: (String, Int64, Int64) -> Void
    private let lock = NSLock()
    private var jobs: [Int: Job] = [:]
    private var told: [Int: Date] = [:]
    private var session: URLSession!

    init(client: NASClient, progress: @escaping (String, Int64, Int64) -> Void) {
        self.client = client
        self.progress = progress
        super.init()
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        config.httpCookieAcceptPolicy = .never
        config.timeoutIntervalForResource = 24 * 3600
        session = URLSession(configuration: config, delegate: self, delegateQueue: nil)
    }

    /// Returns what went wrong, or nil once the file is in place.
    @MainActor
    func download(_ request: URLRequest, id: String, to target: URL, started: (URLSessionTask) -> Void) async -> String? {
        let task = session.downloadTask(with: request)
        started(task)
        return await withCheckedContinuation { next in
            begin(task, Job(id: id, target: target) { job, response, error in
                if let error { return next.resume(returning: Self.explain(error)) }
                next.resume(returning: job.problem)
            })
        }
    }

    @MainActor
    func upload(_ request: URLRequest, id: String, from file: URL, started: (URLSessionTask) -> Void) async -> [String: Any] {
        let task = session.uploadTask(with: request, fromFile: file)
        started(task)
        return await withCheckedContinuation { next in
            begin(task, Job(id: id, target: nil) { job, response, error in
                if let error { return next.resume(returning: ["error": "offline", "message": Self.explain(error)]) }
                next.resume(returning: ["status": (response as? HTTPURLResponse)?.statusCode ?? 0, "body": String(decoding: job.reply, as: UTF8.self)])
            })
        }
    }

    private func begin(_ task: URLSessionTask, _ job: Job) {
        lock.withLock { jobs[task.taskIdentifier] = job }
        task.resume()
    }

    private static func explain(_ error: Error) -> String {
        switch (error as? URLError)?.code {
        case .cancelled: return "Stopped"
        case .notConnectedToInternet, .networkConnectionLost: return "The connection dropped."
        case .timedOut: return "The NAS stopped answering."
        default: return error.localizedDescription
        }
    }

    private func tell(_ task: URLSessionTask, _ done: Int64, _ total: Int64) {
        let id: String? = lock.withLock {
            let key = task.taskIdentifier, now = Date()
            guard done == total || now.timeIntervalSince(told[key] ?? .distantPast) > 0.2 else { return nil }
            told[key] = now
            return jobs[key]?.id
        }
        if let id { progress(id, done, total) }
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData bytesWritten: Int64, totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64) { tell(downloadTask, totalBytesWritten, totalBytesExpectedToWrite) }
    func urlSession(_ session: URLSession, task: URLSessionTask, didSendBodyData bytesSent: Int64, totalBytesSent: Int64, totalBytesExpectedToSend: Int64) { if task is URLSessionUploadTask { tell(task, totalBytesSent, totalBytesExpectedToSend) } }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        let reply = downloadTask.response as? HTTPURLResponse
        lock.withLock {
            guard var job = jobs[downloadTask.taskIdentifier], let target = job.target else { return }
            // The NAS answers with a short JSON message instead of the file when it refuses.
            if reply?.statusCode ?? 0 >= 400 || (reply?.mimeType == "application/json" && ((try? Data(contentsOf: location, options: .mappedIfSafe)).map { $0.count < 600 && String(decoding: $0, as: UTF8.self).contains("\"success\":false") } ?? true)) {
                job.problem = "The NAS would not send that file."
            } else {
                do { try FileManager.default.moveItem(at: location, to: target) } catch { job.problem = "There is not enough free space on this iPhone." }
            }
            jobs[downloadTask.taskIdentifier] = job
        }
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        lock.withLock { if (jobs[dataTask.taskIdentifier]?.reply.count ?? .max) < 1_000_000 { jobs[dataTask.taskIdentifier]?.reply.append(data) } }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        let job = lock.withLock { () -> Job? in told[task.taskIdentifier] = nil; return jobs.removeValue(forKey: task.taskIdentifier) }
        job?.finish(job!, task.response, error)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didReceive challenge: URLAuthenticationChallenge, completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        let (answer, credential, _) = client.judge(challenge)
        completionHandler(answer, credential)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}
