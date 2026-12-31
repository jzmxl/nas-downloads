import SwiftUI

@main
struct DrivebayApp: App {
    @StateObject private var shell = Shell()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            WebScreen(shell: shell)
                .ignoresSafeArea()
                .background(Color(uiColor: Palette.ground))
                .onOpenURL { shell.open($0) }
        }
        .onChange(of: phase) { _, now in
            if now == .background { FinishAlerts.scheduleCheck() }
        }
        .backgroundTask(.appRefresh(FinishAlerts.taskID)) {
            await FinishAlerts.check()
        }
    }
}

/// The page colour behind the app's screens, light and dark, so nothing flashes on launch.
enum Palette {
    static let ground = UIColor { $0.userInterfaceStyle == .dark ? .black : UIColor(red: 236 / 255, green: 238 / 255, blue: 239 / 255, alpha: 1) }
    static let card = UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 23 / 255, green: 24 / 255, blue: 26 / 255, alpha: 1) : .white }
    static let blue = UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 117 / 255, green: 151 / 255, blue: 1, alpha: 1) : UIColor(red: 27 / 255, green: 77 / 255, blue: 245 / 255, alpha: 1) }
}
