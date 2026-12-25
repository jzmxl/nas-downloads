import BackgroundTasks
import Foundation
import UserNotifications

/// Tells the person when a download finishes. While the app is closed, iOS decides
/// when this may check the NAS, so an alert can arrive some time after the finish.
@MainActor
enum FinishAlerts {
    nonisolated static let taskID = "uk.co.jzmxl.nasdownloads.refresh"
    private static let store = UserDefaults.standard
    private static let presenter = Presenter()

    private final class Presenter: NSObject, UNUserNotificationCenterDelegate {
        func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions { [.banner, .list, .sound] }
    }

    static func askPermission() async -> Bool {
        (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])) ?? false
    }

    static func show(id: String, title: String, body: String) {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        let center = UNUserNotificationCenter.current()
        center.delegate = presenter
        center.add(UNNotificationRequest(identifier: "done-" + id, content: content, trigger: nil))
    }

    static func watch(on: Bool, bases: [String], tasks: [[String: Any]]) {
        store.set(on, forKey: "alerts.on")
        store.set(bases, forKey: "alerts.bases")
        remember(tasks)
    }

    private static func remember(_ tasks: [[String: Any]]) {
        var names: [String: String] = [:]
        for task in tasks { if let id = task["id"] as? String { names[id] = task["title"] as? String ?? "" } }
        store.set(names, forKey: "alerts.tasks")
    }

    static func forget() {
        for key in ["alerts.on", "alerts.bases", "alerts.tasks"] { store.removeObject(forKey: key) }
        BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: taskID)
    }

    private static var watched: [String: String] { store.dictionary(forKey: "alerts.tasks") as? [String: String] ?? [:] }

    static func scheduleCheck() {
        guard store.bool(forKey: "alerts.on"), !watched.isEmpty else { return }
        let request = BGAppRefreshTaskRequest(identifier: taskID)
        request.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
        try? BGTaskScheduler.shared.submit(request)
    }

    static func check() async {
        guard store.bool(forKey: "alerts.on"), let tasks = await fetch() else { return scheduleCheck() }
        let known = watched
        var still: [[String: Any]] = []
        for task in tasks {
            guard let id = task["id"] as? String else { continue }
            let title = task["title"] as? String ?? known[id] ?? "Your download"
            let status = task["status"] as? String ?? ""
            if ["finished", "seeding"].contains(status) {
                if known[id] != nil { show(id: id, title: "Download finished", body: title) }
            } else if !["paused", "error"].contains(status) {
                still.append(["id": id, "title": title])
            }
        }
        remember(still)
        scheduleCheck()
    }

    private static func fetch() async -> [[String: Any]]? {
        guard let text = Keychain.read("profile"), let profile = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
              let user = profile["user"] as? String, let pass = profile["pass"] as? String else { return nil }
        let client = NASClient()
        for base in store.stringArray(forKey: "alerts.bases") ?? [] {
            guard let apis = await call(client, base, "query.cgi", ["api": "SYNO.API.Info", "version": "1", "method": "query", "query": "SYNO.API.Auth,SYNO.DownloadStation.Task"], timeout: 6),
                  let auth = apis["SYNO.API.Auth"] as? [String: Any], let list = apis["SYNO.DownloadStation.Task"] as? [String: Any],
                  let authPath = auth["path"] as? String, let listPath = list["path"] as? String else { continue }
            var login = ["api": "SYNO.API.Auth", "version": "\(min(auth["maxVersion"] as? Int ?? 3, 6))", "method": "login", "account": user, "passwd": pass, "session": "DownloadStation", "format": "sid"]
            if let device = profile["device"] as? String, !device.isEmpty {
                login["device_id"] = device
                login["device_name"] = "NAS Downloads iPhone"
            }
            guard let session = await call(client, base, authPath, login, timeout: 10), let sid = session["sid"] as? String else { return nil }
            let data = await call(client, base, listPath, ["api": "SYNO.DownloadStation.Task", "version": "1", "method": "list", "_sid": sid], timeout: 10)
            _ = await call(client, base, authPath, ["api": "SYNO.API.Auth", "version": "1", "method": "logout", "session": "DownloadStation", "_sid": sid], timeout: 4)
            return data?["tasks"] as? [[String: Any]]
        }
        return nil
    }

    private static func call(_ client: NASClient, _ base: String, _ path: String, _ fields: [String: String], timeout: Double) async -> [String: Any]? {
        var safe = CharacterSet.alphanumerics
        safe.insert(charactersIn: "-._~")
        let body = fields.map { "\($0.key)=\($0.value.addingPercentEncoding(withAllowedCharacters: safe) ?? "")" }.joined(separator: "&")
        let reply = await client.send(["url": "\(base)/webapi/\(path)", "headers": [String: String](), "body": body, "timeout": NSNumber(value: timeout)])
        guard let text = reply["body"] as? String, let json = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any], json["success"] as? Bool == true else { return nil }
        return json["data"] as? [String: Any] ?? [:]
    }
}
