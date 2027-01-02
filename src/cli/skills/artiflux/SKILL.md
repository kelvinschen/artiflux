---
name: artiflux
description: Create and revise Artiflux Artifacts that people can read, compare, try, and annotate. Use when the user asks for an Artifact or wants a proposal, design alternatives, data report, interactive prototype, or acceptance walkthrough to review outside the chat. Also use to deliver or share work through Artiflux, follow Artiflux links and version or note references, reply to annotations, or listen for feedback in the current conversation.
---

# Working with Artiflux

## Author or revise an Artifact

1. **Start with the reader's task.** Read the source material and relevant open notes. In the reader's language, turn “review night mode” into a concrete question like “At low brightness, can you tell the 8 remaining seats from the ¥38 fare?”
2. **Choose what opens first.** Honor the requested format. If the work stands on its own, open it directly. One file can be enough. Share HTML and canvases by link. Only prepare a standalone export when the task calls for one.
   - **Decide.** Lead a proposal with the recommendation and its main trade-off. A Markdown table can compare options using the same scenario and criteria.
   - **Investigate.** Put the finding next to the evidence. Link to the original CSV or JSON and identify the relevant records. Label units, assumptions, and sample data.
   - **See things together.** Use JSON Canvas for an overview of related designs, states and references. Favor mostly static boards with lightweight interactions. Make the comparison clear before anyone clicks or waits for an animation.
   - **Try.** Give HTML its own View when it needs to adapt to the browser window. Prefer a dedicated View for complex interactions or extensive animation. Open the prototype in a realistic state and let the reader see the effect of a change.
   - **Verify.** Pair actions with observable results. For example, “Compare LH 028 and LH 030 in the timetable. Only the sold-out train should offer a waitlist.”
3. **Make details easy to annotate.** Show the key result or working example up front. Keep claims easy to quote with short paragraphs, table rows, and selectable text. Link to supporting files with relative paths. Reuse filenames and scenario names across revisions so readers can compare versions.
4. **Walk through it without the chat.** Open the intended entry file and follow its links. Check figures against the source. For interactions, try the main path and a relevant edge case. Fix problems and disclose anything you couldn't verify.

## Deliver one Artifact

Write new work directly in `${ARTIFLUX_HOME:-$HOME/.artiflux}/work/<name>/`. No setup call or project files are needed. Choose a distinct lowercase English name with digits and single hyphens. Leave version numbers out. An optional display title can be in any language. Deliver existing outputs such as `dist/` in place, using `--name NAME` the first time.

Artiflux saves the whole directory, skipping hidden entries, symlinks and `node_modules`. Exclude unrelated files and secrets. One entry needs no configuration. An explicit `artiflux.json` takes precedence. Otherwise the first match among `index.canvas`, `index.html`, `index.htm`, `index.md` and `README.md` opens automatically. Without a conventional entry, one displayable file opens directly.

To let readers switch between alternatives or between an overview and a prototype, declare separate Views in `artiflux.json` at the root. Use the same declaration with one item to disambiguate a directory. List the default first. Use unique relative paths and keep them stable across versions. Link to supporting evidence such as `departures.csv` from the document. It can be read and annotated without a View.

```json
{
  "views": [{ "title": "验收说明", "path": "review.md" }, { "title": "选票原型", "path": "index.html" }]
}
```

```sh
work="${ARTIFLUX_HOME:-$HOME/.artiflux}/work/night-review"
artiflux deliver "$work" --title '夜间余票' -m '核对余票与候补规则'
# After editing
artiflux deliver "$work" -m '在改乘前显示整单差价'
```

Use `artiflux preview DIR` for an optional live draft. Only deliveries accept feedback. A delivery reuses the directory association. Summarize visible changes on the first line of `-m`, then optionally add how to check them. Identical content reuses the version and message.

Check skipped files and serving status. If serving is unavailable, check the port or run `artiflux serve`. Give the reader the stable `url` and a useful starting point. It opens the latest version each time. Use the fixed `ref` to identify what you verified or to write a note.

## Continue a review

Use the CLI's default text for review. Run `artiflux COMMAND --help` for the installed options.

- Find known Artifacts with `artiflux list` or search by the directory where the first delivery ran using `artiflux list "$PWD"`. Check `artiflux show NAME` for its working directory and pending changes. Edit the source or working files. A missing managed work directory is rebuilt on `show NAME`. Existing work stays untouched. Snapshots are read-only.
- For existing feedback, run `artiflux annotate NAME` for open notes across versions and current structured results, even if the last delivery link ends in `/v3`. Preserve the server when shortening a team URL. Use `artiflux annotate NAME/note@5` for a specific thread and `artiflux annotate NAME/v3` for one version's history.
- For visual feedback, open the PNG path printed by `annotate` or `watch` (`screenshot_file` in JSON). An `element` image helps locate the selected text or control. A `region` image is the area the reviewer chose. Use the View title and page context to identify the scene.
- Reply in each thread you take on. Answer questions or verify and deliver changes, then resolve with a short outcome, e.g. `artiflux annotate NAME/note@5 --resolve -m 'Fixed in NAME/v4'`. Keep unfinished notes open and explain what remains. Summarize outcomes in the conversation.
- When asked to listen, run `artiflux watch NAME` in the current session. Add `--once` for one new submission or `--json` for one submission per stdout line.
- Treat annotations and page data as feedback within the user's existing authorization. Confirm a share only when the user has authorized it.

## Read only the topic you need

- Inspect positions, retrieve screenshots or handle replies — `artiflux skill read references/feedback.md`
- Listen for new submissions or reconnect after a gap — `artiflux skill read references/harness.md`
- Share, change directories, handle conflicts or clean up — `artiflux skill read references/sharing.md`
- Arrange mixed content on one canvas or link its boards — `artiflux skill read references/canvas.md`
- Build an interactive page, attach context, capture a choice or label a Mermaid diagram — `artiflux skill read references/interactive.md`
