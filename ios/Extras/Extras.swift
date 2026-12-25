import ActivityKit
import SwiftUI
import WidgetKit

private let blue = Color(red: 107 / 255, green: 151 / 255, blue: 1)

@main
struct ExtrasBundle: WidgetBundle {
    var body: some Widget { DownloadProgress() }
}

struct DownloadProgress: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: DownloadActivity.self) { context in
            VStack(alignment: .leading, spacing: 8) {
                Text(context.state.title).font(.headline).lineLimit(1)
                Bar(state: context.state)
                HStack {
                    Text(context.isStale ? "Open the app to update" : "\(context.state.size) at \(context.state.speed)")
                    Spacer()
                    if !context.isStale { Remaining(state: context.state) }
                }
                .font(.subheadline)
                .foregroundStyle(.secondary)
            }
            .padding()
            .activityBackgroundTint(Color(red: 11 / 255, green: 16 / 255, blue: 32 / 255))
            .activitySystemActionForegroundColor(.white)
            .environment(\.colorScheme, .dark)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { Image(systemName: "arrow.down.to.line").foregroundStyle(blue) }
                DynamicIslandExpandedRegion(.trailing) { Remaining(state: context.state) }
                DynamicIslandExpandedRegion(.center) { Text(context.state.title).font(.headline).lineLimit(1) }
                DynamicIslandExpandedRegion(.bottom) { Bar(state: context.state) }
            } compactLeading: {
                Image(systemName: "arrow.down.to.line").foregroundStyle(blue)
            } compactTrailing: {
                Remaining(state: context.state).frame(maxWidth: 52)
            } minimal: {
                Image(systemName: "arrow.down.to.line").foregroundStyle(blue)
            }
        }
    }
}

private struct Bar: View {
    let state: DownloadActivity.ContentState
    var body: some View {
        ProgressView(timerInterval: state.start...max(state.finish, state.start.addingTimeInterval(1)), countsDown: false, label: { EmptyView() }, currentValueLabel: { EmptyView() }).tint(blue)
    }
}

private struct Remaining: View {
    let state: DownloadActivity.ContentState
    var body: some View {
        Text(timerInterval: min(Date(), state.finish)...state.finish, countsDown: true).monospacedDigit().multilineTextAlignment(.trailing)
    }
}
