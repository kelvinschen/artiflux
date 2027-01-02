# Listen for new feedback

Run `artiflux watch REF` when the user wants to continue the current conversation through an Artifact. Stop the process when asked or when the session ends.

```sh
artiflux watch night-review --json
artiflux watch night-review/v3 --only note --once --timeout 540
artiflux watch night-review/note@5 --once
```

A name follows all versions, including new deliveries and a move to a team server. Use `/v3` for just that version or `/note@5` for replies to one note. A full link works too.

By default the command streams readable text until stopped. With `--json`, each stdout line is one complete browser submission, even when it contains several notes or multiline text. Keep the whole line together. Readiness (`Watching …`), diagnostics and errors go to stderr.

Each object has `ref`, `author` and `type`. Use `--only` to select one type.

| Type     | What arrives                                                                                     |
| -------- | ------------------------------------------------------------------------------------------------ |
| `note`   | All notes submitted together in `notes`, each with its own `note_ref`, text and position summary |
| `reply`  | A written reply with `note_ref`, `text` and the current `status`                                 |
| `result` | A submitted page result with `target`, `key` and `payload`                                       |

For a visual note, open the local PNG at `screenshot_file` when available. The View `title` and page `context` inside each position help identify the scene.

`--once` exits after the first matching submission. `--timeout` limits total runtime in seconds. A timeout exits successfully without emitting a record. Edits, status-only changes and CLI writes produce no records.

Each listener starts with new feedback only. Use `artiflux annotate NAME` for open notes, including anything submitted between waits. To check both, start listening first, then compare references and text for overlap. Other sessions can listen too. Check the latest discussion before acting. Reply in each original thread and resolve completed work. For details run `artiflux skill read references/feedback.md`.
