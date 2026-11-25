#!/usr/bin/env node
// Codex hook: the same recorder as Claude's, writing records with tool codex.
process.env.DECK_TOOL = 'codex';
await import('../claude-status/hook.mjs');
