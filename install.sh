#!/bin/bash
# Installs Claude Deck on this Mac: the fifine Control Deck plugin, the Claude Code and Codex hooks,
# the VS Code companion extension, and the background service phones connect to. Safe to run again; it skips what is already in place.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
PLUGIN="$ROOT/com.jacc.claudedeck.sdPlugin"
DECK_PLUGINS="$HOME/Library/Application Support/HotSpot/StreamDock/plugins"
CODE="${CODE:-/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code}"

echo "1/5 Installing the plugin's one dependency"
[ -d "$PLUGIN/node_modules/ws" ] || (cd "$PLUGIN" && npm install --silent --omit=dev)

echo "2/5 Linking the plugin into the fifine Control Deck app"
if [ ! -d "$DECK_PLUGINS" ]; then
  echo "    Open the fifine Control Deck app once first, then run this again." >&2
  exit 1
fi
ln -sfn "$PLUGIN" "$DECK_PLUGINS/com.jacc.claudedeck.sdPlugin"

echo "3/5 Adding the Claude Code and Codex hooks"
node "$ROOT/add-hooks.mjs" "$PLUGIN/claude-status/hook.mjs" "$PLUGIN/codex-status/hook.mjs"
node "$ROOT/trust-codex-hooks.mjs"

echo "    Laying out the deck's keys"
osascript -e 'quit app "fifine Control Deck"' 2>/dev/null || true
sleep 2
node "$ROOT/fill-deck.mjs"
open -a "fifine Control Deck" 2>/dev/null || true

echo "4/5 Installing the VS Code companion extension"
if [ -x "$CODE" ]; then
  (cd "$ROOT/vscode-companion" && npm run --silent package >/dev/null && "$CODE" --install-extension claude-deck-companion.vsix --force >/dev/null)
  echo "    Reload open VS Code windows (Cmd+Shift+P, 'Reload Window') so they pick it up."
else
  echo "    VS Code not found in /Applications; skipped. Keys still show status."
fi

echo "5/5 Starting the background service, so a phone works as the deck with the fifine app closed"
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
  <key>ProgramArguments</key><array><string>$(command -v node)</string><string>$SERVICE/service.mjs</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/AgentDeck.log</string>
</dict></plist>
PLIST
launchctl bootout "gui/$(id -u)/com.jacc.agentdeck" 2>/dev/null || true
# bootout returns before the old service has gone, and starting the new one until then fails with error 5.
for _ in $(seq 50); do launchctl print "gui/$(id -u)/com.jacc.agentdeck" >/dev/null 2>&1 || break; sleep 0.2; done
launchctl bootstrap "gui/$(id -u)" "$AGENT"

echo "Done. Your deck's keys now show your Claude Code and Codex sessions."
