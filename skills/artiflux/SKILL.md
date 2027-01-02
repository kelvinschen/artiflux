---
name: artiflux
description: Create and revise Artiflux Artifacts that people can read, compare, try, and annotate. Use when the user asks for an Artifact or wants a proposal, design alternatives, data report, interactive prototype, or acceptance walkthrough to review outside the chat. Also use to deliver or share work through Artiflux, follow Artiflux links and version or note references, reply to annotations, or listen for feedback in the current conversation.
---

# Artiflux

An Artifact keeps each version of the work together with its feedback. Someone opening the link without this conversation should know where to start, what to check, and how to point to a detail worth discussing.

For new work, write directly to `${ARTIFLUX_HOME:-$HOME/.artiflux}/work/<name>/`. Use JSON Canvas (`index.canvas`) for a mostly static overview, `index.html` for a prototype or `index.md` for a report. Each works on its own without setup. When delivering both a canvas and a prototype that adapts to the browser window, list them as separate Views in `artiflux.json`.

Run `artiflux deliver DIR` when ready. Give the reader the stable URL. To revise, run `artiflux show NAME` and work in the associated directory.

Run `artiflux skill` for the complete workflow and topic list that match the installed CLI.
