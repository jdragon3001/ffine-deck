#!/bin/bash
# Sets up Agent Deck from nothing: downloads the project into ~/.agent-deck and runs its installer.
#   curl -fsSL https://raw.githubusercontent.com/jdragon3001/ffine-deck/claude-status/get.sh | bash
# Run the same line again to update. Everything sits in one function, so a download cut short runs nothing.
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
  rm -rf "$dest"
  mv "$fresh" "$dest"
  bash "$dest/install.sh" </dev/null
}

main
