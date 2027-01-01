---
name: artiflux
description: Create and revise Artiflux Artifacts that people can read, compare, try, and annotate. Use when the user asks for an Artifact or wants a proposal, side-by-side comparison, data report, interactive prototype, or acceptance walkthrough to review outside the chat. Also use to deliver or share work through Artiflux, follow Artiflux links and version or note references, reply to annotations, or listen for feedback in the current conversation.
---

# Working with Artiflux

## Author or revise an Artifact

1. **Start with the reader's task.** Read the source material and relevant open notes. In the reader's language, turn “review night mode” into a concrete question like “At low brightness, can you tell the 8 remaining seats from the ¥38 fare?”
2. **Choose what opens first.** Honor the requested format. If the work stands on its own, open it directly. One file can be enough.
   - **Decide.** Lead a proposal with the recommendation and its main trade-off. A Markdown table can compare options using the same scenario and criteria.
   - **Investigate.** Put the finding next to the evidence. Link to the original CSV or JSON and identify the relevant records. Label units, assumptions, and sample data.
   - **Try.** Open a working HTML prototype in a realistic state. Let the reader change something and see the consequence.
   - **Verify.** Pair actions with observable results. For example, “Compare LH 028 and LH 030 in the timetable. Only the sold-out train should offer a waitlist.”
3. **Make details easy to annotate.** Show the key result or working example up front. Keep claims easy to quote with short paragraphs, table rows, and selectable text. Link to supporting files with relative paths. Reuse filenames and scenario names across revisions so readers can compare versions.
4. **Walk through it without the chat.** Open the intended entry file and follow its links. Check figures against the source. For interactions, try the main path and a relevant edge case. Fix problems and disclose anything you couldn't verify.

## Deliver one Artifact

For new work use `.artiflux/artifacts/NAME/` under the workspace root. Deliver an existing directory such as `dist/` in place. The entire directory is delivered. Keep unrelated files and secrets out. Hidden entries, symlinks and `node_modules` are skipped.

Choose a stable English kebab-case name combining the subject with a distinguishing detail. Avoid generic names, random suffixes and version numbers. A display title can be in any language.

Use `preview` for a live draft and `deliver` for a version people can annotate. For example, if `review.md` links to a prototype and its timetable, open the guide with `--file`.

```sh
artiflux preview DIR
artiflux deliver DIR --name rail-night-seat-availability --title '夜间余票' --file review.md -m '核对余票与候补规则'
artiflux deliver DIR --file review.md -m '提亮余票数字，保持票价颜色不变'
```

Name the Artifact on first delivery, then reuse the directory and omit the name. Identical content reuses the version and message.

Check the receipt for skipped files and serving status. If serving is unavailable, check the port or run `artiflux serve`. Give the user the delivery link and one useful starting point, such as “Compare the remaining seats with the fare on LH 028.”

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
- Build an interactive page, attach context, capture a choice or label a Mermaid diagram — `artiflux skill read references/interactive.md`
