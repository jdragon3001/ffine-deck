# Agent Deck

Every Claude Code, Codex and chat session on its own key of a fifine Control Deck. Each key shows what its session is doing (working, waiting for you, done), and pressing it jumps to that session's terminal, editor window or Claude tab. A little pet lives on the keys with nothing to show.

## Set it up

You need a Mac with macOS 10.15 or newer, a fifine Control Deck (AmpliGame D6), and Claude Code or Codex. VS Code is optional: with it, a key can jump to the exact terminal.

1. **Plug the deck into your Mac.**
2. **Install fifine's app.** On [fifine's download page](https://fifinemicrophone.com/pages/download-fifine-d6-software), choose the Mac download and open the file it gives you.
3. **Paste this line into Terminal** (press Cmd+Space, type "Terminal", press Return) and press Return:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/jdragon3001/ffine-deck/claude-status/get.sh | bash
   ```

   It takes about a minute and says what it is doing. The fifine app closes and opens again; if macOS asks whether Terminal may control it, click Allow. When it is done, the deck's setup page opens in your browser.
4. **Start a new Claude Code or Codex session.** It shows up on a key. Press the key to jump to it.

Keep the fifine app open, because it runs the keys. To open it whenever your Mac starts, turn on Settings > General > Power On in the fifine app.

If you use VS Code, reload its open windows once (Cmd+Shift+P, "Reload Window"), so a key can jump to the exact terminal.

**To update,** paste the same line again. Your settings and the keys you moved stay as they are.

### If something is off

| What you see | What to do |
|---|---|
| "Not finished: ..." | It says what is missing. Fix that and paste the line again; that is always safe. |
| The keys stay blank | Check that the fifine app is open. Unplug the deck, plug it back in and wait 10 seconds. Still blank: paste the line again. |
| A session has no key | Start a new session. Sessions that were already open before the setup may not show. In Codex, also open `/hooks` and check that the Claude Deck hook is trusted. |
| The light ignores its colour | Press the light button on the deck twice quickly, or step through its modes until your colour shows. |

Pets, colours, the light and more are on the setup page: <http://127.0.0.1:47821> (only your own Mac can open it).

### What it puts on your Mac

It never asks for your password. It downloads this project to `~/.agent-deck`, links it into the fifine app, and fills the deck's empty keys. It adds status hooks to `~/.claude/settings.json` and `~/.codex/hooks.json`, and marks them as trusted in `~/.codex/config.toml`. Your old files are kept beside the new ones, ending in `.before-claude-deck` (`.before-agent-deck` for the deck's layout). It adds a small VS Code extension if you have VS Code, and a background service (`com.jacc.agentdeck`).

## The phone app, and where this stands

An optional phone app (iOS and Android, built with Capacitor) turns a phone into the same deck, paired over Tailscale, with push notifications and home-screen widgets.

> Status: a personal project that works on the author's Mac. It is hardware-specific (macOS plus a fifine Control Deck, which uses the Stream Dock plugin format) and is set up by a script, not a packaged app. Expect rough edges. Not affiliated with or endorsed by Anthropic, OpenAI, fifine or Tailscale; "Claude", "Codex" and "fifine" are used only to say what the project works with.

## What is in the repo

| Folder | What it is |
|---|---|
| `com.jacc.claudedeck.sdPlugin/` | The deck plugin and background service: session store, key rendering, hooks for Claude Code and Codex, the setup web page, the phone link |
| `com.jacc.claudedeck.sdPlugin/claude-status/`, `codex-status/` | Hook scripts that report each session's status to the plugin |
| `com.jacc.claudedeck.sdPlugin/sessions/cloud/` | Cloud session sources (Claude and Codex cloud tasks) mapped onto keys; tests use fake fixtures |
| `vscode-companion/` | A VS Code extension that lets the deck jump to a window, terminal or Claude tab, and start new sessions in a folder |
| `phone/` | The Capacitor phone app (web UI plus iOS and Android shells) |
| `get.sh`, `install.sh` | The line you paste downloads the project (`get.sh`) and sets it up (`install.sh`) |

## Working on it

Clone the repo and run `./install.sh` in it. The deck then runs from that folder, so keep the folder where it is and run it again after changing the code. Running the tests and building the phone app needs Node.js 20 or newer; the deck itself uses the Node.js inside the fifine app. Another deck that loads Stream Dock plugins may work too, but you place its keys by hand in the app.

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
