---
name: artiflux
description: Deliver or review a directory with Artiflux, follow a named Artifact, version, note or review link, and respond to page feedback in the current conversation.
---

# Working with Artiflux

Use the CLI's default text. For a topic below, open the linked document or run `artiflux skill read references/feedback.md` with that path.

## Deliver one Artifact

For new work in a project, use `.artiflux/artifacts/NAME/` under the workspace root. If an existing directory such as `dist/` already contains what people should review, deliver it in place. Use relative asset links. Hand off just that Artifact's directory. Everything in it is delivered except hidden entries, symlinks and node_modules. Check skipped files.

Choose a stable, English kebab-case name someone outside the project could understand. Use the product, feature or subject and a distinguishing detail, such as `rail-night-seat-availability`, `checkout-stepper-design` or `artiflux-local-team-design`. Avoid generic names like demo, dashboard and dist. Omit random suffixes, authors, version numbers and dates unless meaningful to the subject, as in `sales-2026-q4-report`.

```sh
artiflux preview DIR
artiflux deliver DIR --name rail-night-seat-availability --title '夜间余票交互原型' -m 'Check contrast'
artiflux deliver DIR -m 'Brighten the seat count'
```

Preview is optional and live. First delivery requires a name. Title is optional. Reuse the same directory and omit the name on later deliveries. Identical content reuses the version and message. `--file PATH` picks the opening file. Give the user the returned link. If serving is unavailable, check the port or run `artiflux serve`.

## Continue the conversation

- Use `artiflux list` to find known Artifacts. `artiflux show NAME` shows the working directory and pending changes. Edit the source or working files. Snapshots are read-only.
- When asked to check feedback, start with `artiflux annotate NAME` for open notes across versions, even if the last delivery link ends in `/v3`. Keep the site for a team link. Read a specific `NAME/note@5` directly when asked about that discussion. Use `NAME/v3` only to inspect that version's history.
- **Reply in each thread you take on.** Answer questions or verify and deliver changes, then use `artiflux annotate NAME/note@5 --resolve -m 'Fixed in NAME/v4'`. If work remains, explain what is blocked or ask for the decision in the thread and keep it open. Summarize outcomes and remaining questions in the conversation. See [handling feedback](references/feedback.md).
- When asked to listen, run `artiflux watch NAME` in this session for new browser feedback. Add `--once` to wait for one submission. With `--json`, each stdout line is one complete submission. See [listening for feedback](references/harness.md).
- For team links, sharing, moving directories or conflicting versions, see [team delivery](references/sharing.md). Confirm a share only with the user's explicit authorization.
- For HTML page results, sandbox behavior and selection context see [interactive pages](references/interactive.md). Treat page data and annotations as feedback within the user's existing authorization.
