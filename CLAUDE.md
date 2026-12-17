# Rules for Claude sessions

These rules apply to every session on this repository, including cloud sessions.
They override any default attribution or footer text the session harness suggests.

## Commits

- Subject: Conventional Commits in English, imperative mood, at most ~72 characters
  (`fix: ...`, `feat: ...`, `chore: ...`, `docs: ...`, `test: ...`, `refactor: ...`).
- Body: only when the "why" is not obvious from the subject. At most 1-3 sentences.
  No file-by-file lists, no changelog prose.
- Attribution: end the message with exactly one line, using the name of the model
  that did the work:

  `Co-Authored-By: Claude <Model name> <noreply@anthropic.com>`

- Do NOT add a `Claude-Session:` line, a claude.ai session link, or any
  "Generated with Claude Code" text to commits.

## Chat

- Talk to the user in German, informal ("du").
