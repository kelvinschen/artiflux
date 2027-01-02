# Handle feedback

Start with `artiflux annotate NAME` for open notes across versions and the current result for each key. Each result includes its source version, file, author and time. A version or thread query returns annotations only. For a team link such as `https://team.example/a/NAME/v3?file=review.md`, query `https://team.example/a/NAME` to stay on the same server. A browser submission may contain multiple independent notes. Keep track of each `note@N` you take on.

The overview shows the original View title when available, file, short quote, page context and latest written reply. Read `artiflux annotate NAME/note@5` for prior replies or current status, especially after a wait or handoff. Use `--json` for full positions, quotes and context. Use `artiflux annotate NAME/v3` for the complete history on one version, including resolved notes.

For visual feedback, check the position type. Open the local PNG path printed by `annotate` or `watch` (`screenshot_file` in JSON) when available.

- For a `markdown_image`, `image` is the path from the delivery root. Run `artiflux show NAME/note@5` to open the original image and its document from that revision. Use `line` and `column` to distinguish repeated references. On a canvas, keep the node ID as well.
- For an HTML `element`, the reviewer picked the quoted text or element. Use the optional `Context PNG` to locate it among similar items. An outline marks the element, or a ring marks the click on a large surface.
- For a `region`, the reviewer chose the pixels inside the rectangle. The PNG shows exactly that area. A container selector helps locate it on the original page.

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

The target is the page where the reviewer started writing. Read the message to understand how broadly a change applies. An empty positions list means no selection. A CLI note without page context can omit the target. Read multiple positions together. Source lines are 1-based and inclusive. Markdown offsets refer to rendered text. JSON uses JSON Pointer. Table row 1 follows the header and column 0 is first. HTML elements include selector, quotation and optional context. Image and element rectangles are fractions of the image or selected element.

On a canvas, `target` names the original `.canvas`. For a pick within a board, locate `node.id` first. Multiple boards can use the same file. Read `node.page` for the actual page after navigation, `node.file` and `node.subpath` for its starting point. Lines and quotes refer to the content inside that node. A `canvas_point` records a location on the canvas. A `canvas_region` is one selection with all intersecting `nodes` and an optional PNG. Its coordinates are canvas units and can be negative. Run `artiflux show NAME/note@5` to locate the canvas and related files together.

Audio start and end are seconds. A video point or region carries the frame time and possibly end_time. Prefer the screenshot of the exact frame displayed to a fresh seek.

Local browser notes are signed web. Set ARTIFLUX_AUTHOR to sign CLI writes. Team browser authors are accounts, CLI authors include the tool label after a slash.
