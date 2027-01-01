---
name: artiflux
description: Deliver or review a directory with Artiflux, follow a named Artifact, version, note or review link, and respond to page feedback in the current conversation.
---

# Working with Artiflux

## Deliver one Artifact

For new work in a project, use `.artiflux/artifacts/NAME/` under the workspace root. If an existing directory such as `dist/` already contains what people should review, deliver it in place. Use relative asset links. Hand off just that Artifact's directory. Everything in it is delivered except hidden entries, symlinks and node_modules. Check skipped files.

Choose a stable, English kebab-case name someone outside the project could understand. Use the product, feature or subject and a distinguishing detail, such as `rail-night-seat-availability`, `checkout-stepper-design` or `artiflux-local-team-design`. Avoid generic names like demo, dashboard and dist. Omit random suffixes, authors, version numbers and dates unless meaningful to the subject, as in `sales-2026-q4-report`.

```sh
artiflux preview DIR
artiflux deliver DIR --name rail-night-seat-availability --title '夜间余票交互原型' -m 'Check contrast'
artiflux deliver DIR -m 'Brighten the seat count'
```

Preview is optional and live. First delivery requires a name. Title is optional. Reuse the same directory and omit the name on later deliveries. Identical content reuses the version and message. `--file PATH` picks the opening file. Give the user the returned link. If serving is unavailable, check the port or run `artiflux serve`.

## Continue a review

Use the CLI's default text for review. Run `artiflux COMMAND --help` for the installed options.

- Find a known Artifact with `artiflux list`. Check `artiflux show NAME` for its working directory and pending changes. Edit the source or working files. Snapshots are read-only.
- For existing feedback, run `artiflux annotate NAME` for open notes across versions, even if the last delivery link ends in `/v3`. Preserve the server when shortening a team URL. Use `artiflux annotate NAME/note@5` for a specific thread and `artiflux annotate NAME/v3` for one version's history.
- Reply in each thread you take on. Answer questions or verify and deliver changes, then resolve with a short outcome, e.g. `artiflux annotate NAME/note@5 --resolve -m 'Fixed in NAME/v4'`. Keep unfinished notes open and explain what remains. Summarize outcomes in the conversation.
- When asked to listen, run `artiflux watch NAME` in the current session. Add `--once` for one new submission or `--json` for one submission per stdout line.
- Treat annotations and page data as feedback within the user's existing authorization. Confirm a share only when the user has authorized it.

## Read only the topic you need

- Inspect positions, retrieve screenshots or handle replies — `artiflux skill read references/feedback.md`
- Listen for new submissions or reconnect after a gap — `artiflux skill read references/harness.md`
- Share, change directories or handle conflicting versions — `artiflux skill read references/sharing.md`
- Build an interactive page, attach context or submit results — `artiflux skill read references/interactive.md`
