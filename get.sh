#!/bin/bash
# Sets up Agent Deck from nothing: downloads the project into ~/.agent-deck and runs its installer.
#   curl -fsSL https://raw.githubusercontent.com/jdragon3001/ffine-deck/claude-status/get.sh | bash
# Run the same line again to update: that replaces ~/.agent-deck, which holds only the program. The person's settings,
# logos and sessions are in ~/.claude/deck (see sessions/store.mjs), which is never touched. Everything sits in one function, so a download cut short runs nothing.
set -euo pipefail

main() {
  local source="${AGENT_DECK_SOURCE:-https://codeload.github.com/jdragon3001/ffine-deck/tar.gz/refs/heads/claude-status}"
  local dest="$HOME/.agent-deck"
  if [ "$(uname)" != Darwin ]; then echo "Agent Deck only works on a Mac." >&2; exit 1; fi
  if [ -e "$dest" ] && [ ! -f "$dest/.downloaded" ]; then
    echo "There is already something at $dest that this script did not put there. Move it away, then paste the line again." >&2; exit 1
  fi

  echo "Downloading Agent Deck"
  # Beside its final place, so the swap below is one rename.
  fresh="$(mktemp -d "$HOME/.agent-deck-new.XXXXXX")"
  trap 'rm -rf "$fresh"' EXIT
  if ! curl -fsSL --retry 2 "$source" -o "$fresh/project.tgz" || ! tar -xzf "$fresh/project.tgz" -C "$fresh" --strip-components 1 --exclude '*/phone' || [ ! -f "$fresh/install.sh" ]; then
    echo "The download did not work. Check your internet connection, then paste the line again." >&2; exit 1
  fi
  rm "$fresh/project.tgz"
  touch "$fresh/.downloaded"
  # The dependency the working copy already has, so an update still runs if its download fails.
  local ws="com.jacc.claudedeck.sdPlugin/node_modules/ws"
  if [ -d "$dest/$ws" ]; then mkdir -p "$fresh/${ws%/ws}" && cp -R "$dest/$ws" "$fresh/$ws"; fi
  rm -rf "$dest"
  mv "$fresh" "$dest"
  bash "$dest/install.sh" </dev/null
}

main
