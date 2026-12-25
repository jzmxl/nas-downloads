import ActivityKit
import Foundation

/// Lock Screen progress. Only in the build that includes the extras.
@MainActor
enum LiveProgress {
    private static var last = Date.distantPast

    static var available: Bool {
        guard let folder = Bundle.main.builtInPlugInsURL, FileManager.default.fileExists(atPath: folder.appendingPathComponent("Extras.appex").path) else { return false }
        return ActivityAuthorizationInfo().areActivitiesEnabled
    }

    static func update(_ message: [String: Any]) {
        guard available else { return }
        let number = { (key: String) in (message[key] as? NSNumber)?.doubleValue ?? 0 }
        guard number("count") > 0, number("size") > 0, number("eta") > 0 else { return stop() }
        guard Date().timeIntervalSince(last) > 8 else { return }
        last = Date()
        let part = min(0.999, number("got") / number("size")), left = number("eta")
        let state = DownloadActivity.ContentState(
            title: message["title"] as? String ?? "Downloads", speed: message["speed"] as? String ?? "",
            size: ByteCountFormatter.string(fromByteCount: Int64(number("size")), countStyle: .file),
            start: Date(timeIntervalSinceNow: -left * part / (1 - part)), finish: Date(timeIntervalSinceNow: left))
        let content = ActivityContent(state: state, staleDate: state.finish)
        if let current = Activity<DownloadActivity>.activities.first {
            Task { await current.update(content) }
        } else {
            _ = try? Activity.request(attributes: DownloadActivity(), content: content)
        }
    }

    static func stop() {
        for activity in Activity<DownloadActivity>.activities { Task { await activity.end(nil, dismissalPolicy: .immediate) } }
    }
}
