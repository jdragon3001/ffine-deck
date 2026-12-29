#!/bin/bash
# Installs Agent Deck on this Mac: the fifine Control Deck plugin, the Claude Code and Codex hooks, the VS Code
# companion extension, and the background service phones connect to. It needs only macOS and the fifine app, whose
# own Node.js runs everything. Safe to run again; it skips what is already in place.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
PLUGIN="$ROOT/com.jacc.claudedeck.sdPlugin"
APP="${FIFINE_APP:-/Applications/fifine Control Deck.app}"
DECK_PLUGINS="$HOME/Library/Application Support/HotSpot/StreamDock/plugins"
CODE="${CODE:-/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code}"
WAIT="${DECK_WAIT:-120}" # seconds to wait for the deck to be plugged in
PAGE="http://127.0.0.1:47821"

AGAIN="run ./install.sh again"
[ -f "$ROOT/.downloaded" ] && AGAIN="paste the same line into Terminal again"
stop() { printf '\nNot finished: %s\n' "$1" >&2; exit 1; }
trap 'printf "\nNot finished: something unexpected went wrong (install.sh line %s). It is safe to %s.\n" "$LINENO" "$AGAIN" >&2' ERR

echo "1/6 Looking for the fifine app and your deck"
if [ ! -d "$APP" ]; then
  open "https://fifinemicrophone.com/pages/download-fifine-d6-software" 2>/dev/null || true
  stop "the fifine Control Deck app is not installed. Its download page is opening in your browser: choose the Mac download, install it, then $AGAIN."
fi
NODE="$APP/Contents/Helpers/node20"
[ -x "$NODE" ] || NODE="$(command -v node || true)"
if [ -z "$NODE" ] || ! "$NODE" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' 2>/dev/null; then
  stop "your fifine Control Deck app is too old. Update it from https://fifinemicrophone.com/pages/download-fifine-d6-software, then $AGAIN."
fi
# The app makes its folders when it first opens, and a layout for the deck when that is first plugged in.
ready() { [ -d "$DECK_PLUGINS" ] && "$NODE" "$ROOT/fill-deck.mjs" --ready; }
if ! ready; then
  open -a "$APP" 2>/dev/null || true
  echo "    Waiting for your deck. Plug it into this Mac now if it isn't already."
  until ready; do
    if [ "$SECONDS" -ge "$WAIT" ]; then
      # A deck that reports no serial number still shows on USB (12610 is the maker's id): go on, and let the check at the end tell.
      [ -d "$DECK_PLUGINS" ] && ioreg -p IOUSB -l -w0 | grep '"idVendor" = 12610' >/dev/null && break
      stop "the fifine app has not seen your deck. Check that it is plugged in straight into the Mac and shows up in the fifine Control Deck window, then $AGAIN."
    fi
    sleep 1
  done
fi
echo "    Found it."

echo "2/6 Getting the plugin's one dependency"
if ! "$NODE" -e 'const at = f => JSON.parse(fs.readFileSync(`${process.argv[1]}/${f}`)); process.exit(at("node_modules/ws/package.json").version === at("package-lock.json").packages["node_modules/ws"].version ? 0 : 1)' "$PLUGIN" 2>/dev/null; then
  # Without npm, which people may not have: the same file npm would fetch, checked against the lock file.
  read -r url sum < <("$NODE" -p 'const w = JSON.parse(fs.readFileSync(process.argv[1])).packages["node_modules/ws"]; w.resolved + " " + w.integrity.replace("sha512-", "")' "$PLUGIN/package-lock.json")
  mkdir -p "$PLUGIN/node_modules"
  tmp="$(mktemp -d "$PLUGIN/node_modules/.ws.XXXXXX")"
  curl -fsSL --retry 2 "$url" -o "$tmp/ws.tgz" || { rm -rf "$tmp"; stop "a download did not work. Check your internet connection, then $AGAIN."; }
  [ "$(openssl dgst -sha512 -binary "$tmp/ws.tgz" | base64 | tr -d '\n')" = "$sum" ] || { rm -rf "$tmp"; stop "a download arrived damaged, so it was not used. Please $AGAIN."; }
  mkdir "$tmp/ws" && tar -xzf "$tmp/ws.tgz" -C "$tmp/ws" --strip-components 1
  rm -rf "$PLUGIN/node_modules/ws" && mv "$tmp/ws" "$PLUGIN/node_modules/ws" && rm -rf "$tmp"
fi

echo "3/6 Connecting Claude Code and Codex"
"$NODE" "$ROOT/add-hooks.mjs" "$PLUGIN/claude-status/hook.mjs" "$PLUGIN/codex-status/hook.mjs" || stop "a settings file could not be read (see above). Fix or move it, then $AGAIN."
codex=yes
"$NODE" "$ROOT/trust-codex-hooks.mjs" || codex=no

echo "4/6 Laying out the deck's keys (the fifine app closes and opens again; if macOS asks to allow this, click Allow)"
LINK="$DECK_PLUGINS/com.jacc.claudedeck.sdPlugin"
# A copy put there by hand would swallow the link: set it aside.
if [ -d "$LINK" ] && [ ! -L "$LINK" ]; then mv "$LINK" "$DECK_PLUGINS/../com.jacc.claudedeck.old-$(date +%s)"; fi
ln -sfn "$PLUGIN" "$LINK"
# The app writes its layouts when it closes, so it has to be gone before they change.
running() { pgrep -f "$APP/Contents/MacOS/" >/dev/null 2>&1; }
osascript -e 'quit app "fifine Control Deck"' >/dev/null 2>&1 || true
for _ in $(seq 20); do running || break; sleep 0.5; done
if running; then pkill -f "$APP/Contents/MacOS/" || true; sleep 2; fi
laid=yes
"$NODE" "$ROOT/fill-deck.mjs" || laid=no
open -a "$APP" 2>/dev/null || true # whatever happened: without the app every key is dead
[ "$laid" = yes ] || stop "the deck's keys could not be laid out (see above). To retry, $AGAIN."

echo "5/6 Installing the VS Code companion extension"
if [ -x "$CODE" ]; then
  if bash "$ROOT/vscode-companion/package.sh" "$NODE" && "$CODE" --install-extension "$ROOT/vscode-companion/claude-deck-companion.vsix" --force >/dev/null 2>&1; then
    echo "    Reload open VS Code windows (Cmd+Shift+P, 'Reload Window') so they pick it up."
  else
    echo "    That did not work, so a key may not find the exact VS Code terminal. Everything else works; $AGAIN to retry."
  fi
else
  echo "    VS Code is not in the Applications folder; skipped. Keys still show status."
fi

echo "6/6 Starting the background service, so a phone works as the deck with the fifine app closed"
# A copy, because macOS keeps background services out of folders like the Desktop. Run this again after an update.
SERVICE="$HOME/Library/Application Support/AgentDeck"
AGENT="$HOME/Library/LaunchAgents/com.jacc.agentdeck.plist"
mkdir -p "$SERVICE" "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
rsync -a --delete --exclude '*.test.mjs' --exclude 'fake-*.mjs' --exclude 'app/' --include 'node_modules/' --include 'node_modules/ws/***' --exclude 'node_modules/*' "$PLUGIN/" "$SERVICE/"
cat > "$AGENT" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.jacc.agentdeck</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>$SERVICE/service.mjs</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/AgentDeck.log</string>
</dict></plist>
PLIST
launchctl bootout "gui/$(id -u)/com.jacc.agentdeck" 2>/dev/null || true
# bootout returns before the old service has gone, and starting the new one until then fails with error 5.
for _ in $(seq 50); do launchctl print "gui/$(id -u)/com.jacc.agentdeck" >/dev/null 2>&1 || break; sleep 0.2; done
launchctl bootstrap "gui/$(id -u)" "$AGENT" || echo "    It did not start, so a phone cannot be the deck yet. The keys work without it; $AGAIN to retry."

# The setup page knows whether the deck's keys have really come up.
echo "    Checking the deck"
seen=""
for _ in $(seq "${DECK_CHECK:-40}"); do
  seen="$(curl -fs --max-time 2 "$PAGE/api/preview" 2>/dev/null | head -c 200 || true)"
  case "$seen" in *'"real":true'*) break ;; esac
  sleep 1
done
[ -z "$seen" ] || open "$PAGE/" 2>/dev/null || true
case "$seen" in
  *'"real":true'*) printf '\nDone. Your deck is working, and its setup page is open in your browser: %s\n' "$PAGE" ;;
  *) printf '\nInstalled, but the deck has not come up yet. Unplug it, plug it back in and wait 10 seconds. If the keys stay blank, %s.\n' "$AGAIN" ;;
esac
cat <<'NEXT'
Next:
  - Start a new Claude Code or Codex session. It shows up on a key; press the key to jump to it.
  - Keep the fifine app open, because it runs the keys. To open it whenever your Mac starts: in the fifine app, Settings > General > Power On.
NEXT
if [ "$codex" = no ]; then echo "  - If you use Codex: open /hooks in it once and trust the Claude Deck hook. Until then its sessions get no key."; fi
