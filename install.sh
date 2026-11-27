#!/bin/bash
# Installs Claude Deck on this Mac: the fifine Control Deck plugin, the Claude Code and Codex hooks,
# and the VS Code companion extension. Safe to run again; it skips what is already in place.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
PLUGIN="$ROOT/com.jacc.claudedeck.sdPlugin"
DECK_PLUGINS="$HOME/Library/Application Support/HotSpot/StreamDock/plugins"
CODE="${CODE:-/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code}"

echo "1/4 Installing the plugin's one dependency"
[ -d "$PLUGIN/node_modules/ws" ] || (cd "$PLUGIN" && npm install --silent --omit=dev)

echo "2/4 Linking the plugin into the fifine Control Deck app"
if [ ! -d "$DECK_PLUGINS" ]; then
  echo "    Open the fifine Control Deck app once first, then run this again." >&2
  exit 1
fi
ln -sfn "$PLUGIN" "$DECK_PLUGINS/com.jacc.claudedeck.sdPlugin"

echo "3/4 Adding the Claude Code and Codex hooks"
node "$ROOT/add-hooks.mjs" "$PLUGIN/claude-status/hook.mjs" "$PLUGIN/codex-status/hook.mjs"
node "$ROOT/trust-codex-hooks.mjs"

echo "    Laying out the deck's keys"
osascript -e 'quit app "fifine Control Deck"' 2>/dev/null || true
sleep 2
node "$ROOT/fill-deck.mjs"
open -a "fifine Control Deck" 2>/dev/null || true

echo "4/4 Installing the VS Code companion extension"
if [ -x "$CODE" ]; then
  (cd "$ROOT/vscode-companion" && npm run --silent package >/dev/null && "$CODE" --install-extension claude-deck-companion.vsix --force >/dev/null)
  echo "    Reload open VS Code windows (Cmd+Shift+P, 'Reload Window') so they pick it up."
else
  echo "    VS Code not found in /Applications; skipped. Keys still show status."
fi

echo "Done. Your deck's keys now show your Claude Code and Codex sessions."
