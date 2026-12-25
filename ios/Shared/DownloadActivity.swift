import ActivityKit
import Foundation

struct DownloadActivity: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var title: String
        var speed: String
        var size: String
        /// The bar runs between these on its own, so it keeps moving between updates.
        var start: Date
        var finish: Date
    }
}
