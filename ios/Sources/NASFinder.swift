import Foundation
import Network

/// Looks for Synology NASes that announce themselves on this Wi-Fi.
@MainActor
final class NASFinder {
    func find() async -> [[String: String]] {
        let browser = NWBrowser(for: .bonjourWithTXTRecord(type: "_http._tcp", domain: nil), using: .tcp)
        browser.start(queue: .main)
        try? await Task.sleep(for: .seconds(4))
        let results = browser.browseResults
        browser.cancel()
        var found: [String: [String: String]] = [:]
        for result in results {
            guard case let .service(name, _, _, _) = result.endpoint, case let .bonjour(text) = result.metadata else { continue }
            let record = text.dictionary
            guard record["vendor"]?.lowercased().contains("synology") == true, let ip = await Self.address(of: result.endpoint) else { continue }
            var address = ip
            if let port = record["secure_admin_port"], port != "5001", Int(port) != nil {
                address = "https://\(ip):\(port)"
            } else if record["secure_admin_port"] == nil, let port = record["admin_port"], port != "5000", Int(port) != nil {
                address = "http://\(ip):\(port)"
            }
            found[ip] = ["name": record["model"].map { "\(name) (\($0))" } ?? name, "address": address]
        }
        return found.values.sorted { ($0["name"] ?? "") < ($1["name"] ?? "") }
    }

    private static func address(of endpoint: NWEndpoint) async -> String? {
        let options = NWParameters.tcp
        (options.defaultProtocolStack.internetProtocol as? NWProtocolIP.Options)?.version = .v4
        let connection = NWConnection(to: endpoint, using: options)
        connection.start(queue: .main)
        defer { connection.cancel() }
        for _ in 0..<15 {
            if case .ready = connection.state, case let .hostPort(host, _)? = connection.currentPath?.remoteEndpoint {
                return "\(host)".components(separatedBy: "%").first
            }
            try? await Task.sleep(for: .milliseconds(200))
        }
        return nil
    }
}
