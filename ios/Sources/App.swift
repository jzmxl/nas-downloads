import SwiftUI

@main
struct NASDownloadsApp: App {
    @StateObject private var shell = Shell()

    var body: some Scene {
        WindowGroup {
            WebScreen(shell: shell)
                .ignoresSafeArea()
                .background(Color(red: 11 / 255, green: 16 / 255, blue: 32 / 255))
                .preferredColorScheme(.dark)
                .onOpenURL { shell.open($0) }
        }
    }
}
