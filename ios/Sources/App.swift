import SwiftUI

@main
struct NASDownloadsApp: App {
    @StateObject private var shell = Shell()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            WebScreen(shell: shell)
                .ignoresSafeArea()
                .background(Color(red: 11 / 255, green: 16 / 255, blue: 32 / 255))
                .preferredColorScheme(.dark)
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
