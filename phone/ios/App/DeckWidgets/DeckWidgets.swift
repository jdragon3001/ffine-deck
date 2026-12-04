import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

private let red = Color(red: 1, green: 0.23, blue: 0.28), green = Color(red: 0.18, green: 0.83, blue: 0.42)
private let ground = Color(red: 0.03, green: 0.035, blue: 0.04)
private func color(_ state: String) -> Color { state == "blocked" ? red : state == "done" || state == "working" ? green : .gray }
private func word(_ state: String) -> String { state == "blocked" ? "Needs you" : state == "done" ? "Done" : "Working" }

struct DeckEntry: TimelineEntry { let date: Date; let summary: DeckSummary }

struct DeckProvider: TimelineProvider {
    func placeholder(in context: Context) -> DeckEntry { DeckEntry(date: .now, summary: DeckSummary(blocked: 1, done: 2, working: 3)) }
    func getSnapshot(in context: Context, completion: @escaping (DeckEntry) -> Void) { completion(DeckEntry(date: .now, summary: .load())) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<DeckEntry>) -> Void) {
        completion(Timeline(entries: [DeckEntry(date: .now, summary: .load())], policy: .never)) // the app reloads it when something changes
    }
}

private struct Count: View {
    let n: Int, label: String, tint: Color
    var body: some View {
        HStack(spacing: 8) {
            Circle().fill(n > 0 ? tint : .gray.opacity(0.4)).frame(width: 9, height: 9)
            Text(label).font(.caption).foregroundStyle(.secondary)
            Spacer(minLength: 4)
            Text("\(n)").font(.title3.weight(.semibold)).monospacedDigit().foregroundStyle(n > 0 ? .primary : .tertiary)
        }
    }
}

struct DeckWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let summary: DeckSummary
    private var counts: some View {
        VStack(alignment: .leading, spacing: 6) {
            Count(n: summary.blocked, label: "Needs you", tint: red)
            Count(n: summary.done, label: "Done", tint: green)
            Count(n: summary.working, label: "Working", tint: green)
            Spacer(minLength: 0)
            if let date = summary.date { (Text("As of ") + Text(date, style: .time)).font(.caption2).foregroundStyle(.tertiary) } else { Text("Open to connect").font(.caption2).foregroundStyle(.tertiary) }
        }
    }
    var body: some View {
        switch family {
        case .accessoryCircular:
            VStack(spacing: 0) { Text("\(summary.blocked)").font(.title2.weight(.bold)); Text("need you").font(.system(size: 9)) }
        case .accessoryRectangular:
            VStack(alignment: .leading) { Text("Agent Deck").font(.headline); Text("\(summary.blocked) need you · \(summary.done) done"); Text("\(summary.working) working") }
        case .systemMedium:
            HStack(spacing: 18) {
                counts.frame(width: 120)
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(summary.names.prefix(4), id: \.self) { item in
                        HStack { Circle().fill(color(item.state)).frame(width: 7, height: 7); Text(item.name).font(.caption).lineLimit(1); Spacer(); Text(word(item.state)).font(.caption2).foregroundStyle(.secondary) }
                    }
                    Spacer(minLength: 0)
                }
            }
        default: counts
        }
    }
}

struct DeckWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "DeckWidget", provider: DeckProvider()) { entry in
            DeckWidgetView(summary: entry.summary).environment(\.colorScheme, .dark).containerBackground(ground, for: .widget).widgetURL(URL(string: "agentdeck://open"))
        }
        .configurationDisplayName("Agent Deck")
        .description("How many sessions need you, are done or are working.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular])
    }
}

struct DeckLiveActivity: Widget {
    private func line(_ s: DeckActivityAttributes.ContentState) -> some View {
        HStack(spacing: 18) {
            Label("\(s.blocked)", systemImage: "exclamationmark.circle.fill").foregroundStyle(s.blocked > 0 ? red : .secondary)
            Label("\(s.done)", systemImage: "checkmark.circle.fill").foregroundStyle(s.done > 0 ? green : .secondary)
            Label("\(s.working)", systemImage: "circle.dotted").foregroundStyle(.secondary)
        }.font(.headline).monospacedDigit()
    }
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: DeckActivityAttributes.self) { context in
            HStack { Text("Agent Deck").font(.subheadline.weight(.semibold)); Spacer(); line(context.state) }
                .padding().activityBackgroundTint(ground).environment(\.colorScheme, .dark)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.bottom) { line(context.state) }
            } compactLeading: {
                Image(systemName: "square.grid.3x2.fill").foregroundStyle(context.state.blocked > 0 ? red : .secondary)
            } compactTrailing: {
                Text("\(context.state.blocked > 0 ? context.state.blocked : context.state.working)").monospacedDigit().foregroundStyle(context.state.blocked > 0 ? red : green)
            } minimal: {
                Text("\(context.state.blocked)").foregroundStyle(context.state.blocked > 0 ? red : .secondary)
            }
        }
    }
}

/// For Control Center, the Lock Screen and the Action button (iOS 18).
@available(iOS 18.0, *)
struct DeckControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "DeckControl") {
            ControlWidgetButton(action: OpenDeckIntent()) { Label("Open Deck", systemImage: "square.grid.3x2.fill") }
        }
        .displayName("Open Deck")
    }
}

@main
struct DeckWidgets: WidgetBundle {
    var body: some Widget {
        DeckWidget()
        DeckLiveActivity()
        if #available(iOS 18.0, *) { DeckControl() }
    }
}
