import AppIntents

struct DeckShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: OpenDeckIntent(), phrases: ["Open \(.applicationName)", "Show my \(.applicationName)"],
                    shortTitle: "Open Deck", systemImageName: "square.grid.3x2.fill")
    }
}
