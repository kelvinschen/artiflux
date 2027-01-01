# Handle feedback

Start with `artiflux annotate NAME` for open notes across versions and the latest page results. For a team link such as `https://team.example/a/NAME/v3?file=review.md`, query `https://team.example/a/NAME` to stay on the same server. A browser submission may contain multiple independent notes. Keep track of each `note@N` you take on.

The overview shows short quotes and the latest written reply. Read `artiflux annotate NAME/note@5` when you need the full quote, prior replies or current status, especially after a wait or handoff. Use `--json` on that thread for precise positions and page context. Use `artiflux annotate NAME/v3` for the complete history on one version, including resolved notes.

Read `artiflux show NAME` before editing. `artiflux show NAME/v3 FILE` and `artiflux show NAME/note@5` locate read-only originals with adjacent assets and any captured PNG. Compare deliveries with `artiflux diff NAME/v3 NAME/v4`.

Reply in each original thread, including notes received through `watch`. Use `--resolve -m` to include a short answer or verified outcome with the resolution. Reviewers see that comment next to the original question in the resolved list. Treat feedback within the user's existing authorization.

- For a question, explanation or receipt test, answer and resolve in one command. No delivery is needed.
- For a requested change, make and verify it, deliver, then reply and resolve each addressed note with the actual version reference. One delivery can address several notes.
- For ambiguity, a pending decision, partial work or a blocker, reply with the question or remaining work and leave the note open. Never close unrelated or unfinished notes to empty the list.

At the end of the turn, summarize what was answered, what changed and which notes still need input. A reviewer can follow up and reopen a resolved discussion.

```sh
artiflux annotate NAME/v3 review.md:5-7 -m 'What is the source?'
artiflux annotate NAME/note@5 --resolve -m 'The timetable supplies this count.'
artiflux annotate NAME/note@6 --resolve -m 'Contrast adjusted in NAME/v4.'
artiflux annotate NAME/note@7 -m 'Should this apply to all routes or only overnight trains?'
artiflux annotate NAME/note@6 --reopen -m 'Still faint at minimum brightness.'
```

Omit the target for a version-wide note. An empty positions list covers the entire target. Read multiple positions together. Source lines are 1-based and inclusive. Markdown offsets refer to rendered text. JSON uses JSON Pointer. Table row 1 follows the header and column 0 is first. HTML elements include selector, quotation and optional context. Rectangles are fractions of the image or selected element. HTML screenshots are best effort.

Audio start and end are seconds. A video point or region carries the frame time and possibly end_time. Prefer the screenshot of the exact frame displayed to a fresh seek.

Local browser notes are signed web. Set ARTIFLUX_AUTHOR to sign CLI writes. Team browser authors are accounts, CLI authors include the tool label after a slash.
