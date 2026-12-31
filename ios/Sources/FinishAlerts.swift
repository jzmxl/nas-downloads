import BackgroundTasks
import Foundation
import UserNotifications

/// Tells the person when a download finishes or the NAS has a problem. While the app is closed, iOS decides
/// when this may check the NAS, so an alert can arrive some time after the finish.
@MainActor
enum FinishAlerts {
    nonisolated static let taskID = "uk.co.jzmxl.drivebay.refresh"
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

    static func watch(on: Bool, health: Bool, bases: [String], tasks: [[String: Any]]) {
        store.set(on, forKey: "alerts.on")
        store.set(health, forKey: "alerts.health")
        store.set(bases, forKey: "alerts.bases")
        remember(tasks)
    }

    private static func remember(_ tasks: [[String: Any]]) {
        var names: [String: String] = [:]
        for task in tasks { if let id = task["id"] as? String { names[id] = task["title"] as? String ?? "" } }
        store.set(names, forKey: "alerts.tasks")
    }

    static func forget() {
        for key in ["alerts.on", "alerts.health", "alerts.said", "alerts.bases", "alerts.tasks"] { store.removeObject(forKey: key) }
        BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: taskID)
    }

    private static var watched: [String: String] { store.dictionary(forKey: "alerts.tasks") as? [String: String] ?? [:] }

    static func scheduleCheck() {
        guard (store.bool(forKey: "alerts.on") && !watched.isEmpty) || store.bool(forKey: "alerts.health") else { return }
        let request = BGAppRefreshTaskRequest(identifier: taskID)
        request.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
        try? BGTaskScheduler.shared.submit(request)
    }

    static func check() async {
        let finishes = store.bool(forKey: "alerts.on") && !watched.isEmpty, health = store.bool(forKey: "alerts.health")
        defer { scheduleCheck() }
        guard finishes || health, let found = await fetch(tasks: finishes, storage: health) else { return }
        if let tasks = found.tasks { report(tasks) }
        if let storage = found.storage { report(storage: storage) }
    }

    private static func report(_ tasks: [[String: Any]]) {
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
    }

    /// Says each problem once, and again only if it changes.
    private static func report(storage: [String: Any]) {
        let fine: Set<String> = ["", "normal", "initialized", "not_use", "not_used", "sys_partition_normal", "safe", "passed", "background", "scrubbing", "creating", "deleting", "repairing", "expanding", "none"]
        var problems: [String] = []
        for disk in storage["disks"] as? [[String: Any]] ?? [] {
            let name = disk["name"] as? String ?? "A drive"
            let states = [disk["status"] as? String ?? "", disk["smart_status"] as? String ?? ""].map { $0.lowercased() }
            if states.contains(where: { $0.contains("crash") || $0.contains("fail") || $0.contains("critical") }) {
                problems.append("\(name) has failed")
            } else if states.contains(where: { !fine.contains($0) }) || disk["exceed_bad_sector_thr"] as? Bool == true || disk["below_remain_life_thr"] as? Bool == true {
                problems.append("\(name) needs attention")
            }
        }
        for volume in storage["volumes"] as? [[String: Any]] ?? [] {
            let name = (volume["id"] as? String ?? "A volume").replacingOccurrences(of: "_", with: " ").capitalized
            let state = (volume["status"] as? String ?? "").lowercased()
            if !fine.contains(state) { problems.append("\(name): \(state.replacingOccurrences(of: "_", with: " "))") }
            let sizes = volume["size"] as? [String: Any]
            if let total = Double("\(sizes?["total"] ?? "")"), let used = Double("\(sizes?["used"] ?? "")"), total > 0, used / total >= 0.9 { problems.append("\(name) is over 90% full") }
        }
        let said = problems.joined(separator: ". ")
        if !said.isEmpty, said != store.string(forKey: "alerts.said") { show(id: "health", title: "Your NAS needs you", body: said) }
        store.set(said, forKey: "alerts.said")
    }

    private static func fetch(tasks: Bool, storage: Bool) async -> (tasks: [[String: Any]]?, storage: [String: Any]?)? {
        guard let text = Keychain.read("profile"), let profile = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
              let user = profile["user"] as? String, let pass = profile["pass"] as? String else { return nil }
        let client = NASClient()
        for base in store.stringArray(forKey: "alerts.bases") ?? [] {
            guard let apis = await call(client, base, "query.cgi", ["api": "SYNO.API.Info", "version": "1", "method": "query", "query": "SYNO.API.Auth,SYNO.DownloadStation.Task,SYNO.Storage.CGI.Storage"], timeout: 6),
                  let auth = apis["SYNO.API.Auth"] as? [String: Any], let authPath = auth["path"] as? String else { continue }
            var login = ["api": "SYNO.API.Auth", "version": "\(min(auth["maxVersion"] as? Int ?? 3, 6))", "method": "login", "account": user, "passwd": pass, "format": "sid"]
            if let device = profile["device"] as? String, !device.isEmpty {
                login["device_id"] = device
                login["device_name"] = "Drivebay iPhone"
            }
            guard let session = await call(client, base, authPath, login, timeout: 10), let sid = session["sid"] as? String else { return nil }
            var list: [[String: Any]]?, drives: [String: Any]?
            if tasks, let path = (apis["SYNO.DownloadStation.Task"] as? [String: Any])?["path"] as? String {
                list = await call(client, base, path, ["api": "SYNO.DownloadStation.Task", "version": "1", "method": "list", "_sid": sid], timeout: 8)?["tasks"] as? [[String: Any]]
            }
            if storage, let path = (apis["SYNO.Storage.CGI.Storage"] as? [String: Any])?["path"] as? String {
                drives = await call(client, base, path, ["api": "SYNO.Storage.CGI.Storage", "version": "1", "method": "load_info", "_sid": sid], timeout: 8)
            }
            _ = await call(client, base, authPath, ["api": "SYNO.API.Auth", "version": "1", "method": "logout", "_sid": sid], timeout: 4)
            return (list, drives)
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
