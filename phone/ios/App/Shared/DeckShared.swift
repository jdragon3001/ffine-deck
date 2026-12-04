import ActivityKit
import AppIntents
import Foundation

/// What the widgets show: counts and repo names, never a prompt or a title. Written by the app while it is open.
struct DeckSummary: Codable {
    struct Item: Codable, Hashable { var name: String; var state: String }
    var blocked = 0
    var done = 0
    var working = 0
    var names: [Item] = []
    var mac = ""
    var at: Double = 0 // ms since 1970

    static let group = "group.com.jacc.agentdeck"
    static let key = "summary"

    static func load() -> DeckSummary {
        guard let data = UserDefaults(suiteName: group)?.data(forKey: key) else { return DeckSummary() }
        return (try? JSONDecoder().decode(DeckSummary.self, from: data)) ?? DeckSummary()
    }
    func save() {
        UserDefaults(suiteName: DeckSummary.group)?.set(try? JSONEncoder().encode(self), forKey: DeckSummary.key)
    }
    var date: Date? { at > 0 ? Date(timeIntervalSince1970: at / 1000) : nil }
}

struct DeckActivityAttributes: ActivityAttributes {
    /// The Mac sends these same fields in its Live Activity pushes.
    struct ContentState: Codable, Hashable { var blocked: Int; var done: Int; var working: Int }
    var mac: String
}

/// For the Action button, Shortcuts, Siri and the Control Center control.
struct OpenDeckIntent: AppIntent {
    static let title: LocalizedStringResource = "Open Deck"
    static let description = IntentDescription("Opens Agent Deck.")
    static let openAppWhenRun = true
    @MainActor func perform() async throws -> some IntentResult { .result() }
}
