# Agent Deck

Every Claude Code, Codex and chat session on its own key of a fifine Control Deck. Each key shows what its session is doing (working, waiting for you, done), and pressing it jumps to that session's terminal, editor window or Claude tab. Keys with nothing to show become a small "seal aquarium".

An optional phone app (iOS and Android, built with Capacitor) turns a phone into the same deck, paired over Tailscale, with push notifications and home-screen widgets.

> Status: a personal project that works on the author's Mac. It is hardware-specific (macOS plus a fifine Control Deck, which uses the Stream Dock plugin format) and has no packaged release. Expect rough edges. Not affiliated with or endorsed by Anthropic, OpenAI, fifine or Tailscale; "Claude", "Codex" and "fifine" are used only to say what the project works with.

## What is in the repo

| Folder | What it is |
|---|---|
| `com.jacc.claudedeck.sdPlugin/` | The deck plugin and background service: session store, key rendering, hooks for Claude Code and Codex, the setup web page, the phone link |
| `com.jacc.claudedeck.sdPlugin/claude-status/`, `codex-status/` | Hook scripts that report each session's status to the plugin |
| `com.jacc.claudedeck.sdPlugin/sessions/cloud/` | Cloud session sources (Claude and Codex cloud tasks) mapped onto keys; tests use fake fixtures |
| `vscode-companion/` | A VS Code extension that lets the deck jump to a window, terminal or Claude tab, and start new sessions in a folder |
| `phone/` | The Capacitor phone app (web UI plus iOS and Android shells) |
| `install.sh` | One-step installer for a Mac |

## Requirements

- macOS 10.15 or newer
- A fifine Control Deck (or another deck that loads Stream Dock plugins) with its app installed and opened once
- Node.js 20 or newer
- Claude Code and/or Codex installed, to have sessions to show
- Optional: VS Code (companion extension), Tailscale (phone pairing), an Apple developer account (to build the iOS app yourself)

## Install

```bash
./install.sh
```

It installs the plugin's one runtime dependency, links the plugin into the fifine app, adds the status hooks to Claude Code and Codex, lays out the deck's keys, installs the VS Code companion if VS Code is found, and starts a background service (a launchd agent) that phones connect to. It is safe to run again. Run it again after updating the code.

To look at the setup page without a deck:

```bash
PORT=8080 npm run dev
```

## Phone app

The phone app lives in `phone/`. It is built with Capacitor, so you build and sign it yourself:

```bash
cd phone
npm install
npm run sync          # builds the web UI and syncs the native projects
npx cap open ios      # or: npx cap open android
```

Set your own Apple development team and bundle identifiers in Xcode (the team id in the project file is intentionally blank). Pairing happens over your Tailscale network using a short code shown on the setup page. Push notifications need an Apple APNs key, which you place in `~/.claude/deck/apns.json` on your Mac; no keys are included in this repo.

## Tests

```bash
cd com.jacc.claudedeck.sdPlugin && npm test     # plugin, hooks, setup page
cd phone && npm test                            # phone link logic
```

Some tests drive a headless browser (Playwright) and fake decks and phones, so they take a while.

## Privacy

Everything runs on your computer. The hooks read your Claude Code and Codex session status locally; the phone link uses your own Tailscale network. Claude and Codex logos are read at runtime from the apps you already have installed and are not included here.

## Licence

[MIT](LICENSE)
