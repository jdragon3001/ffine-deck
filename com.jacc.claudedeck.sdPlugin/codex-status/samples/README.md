Payloads Codex sends to a command hook, as JSON on stdin.
- user-prompt-submit.json and stop.json: captured from codex-cli 0.167.0-alpha.4.1 (`codex exec` with a capture command as the hook); only the home folder in transcript_path was changed.
- permission-request.json: `codex exec` never raises an approval request, so it was not captured. It has the required fields of OpenAI's published schema (codex-rs/hooks/schema/generated/permission-request.command.input.schema.json), on the captured session and turn.
