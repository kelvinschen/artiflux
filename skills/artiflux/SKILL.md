---
name: artiflux
description: Create and revise Artiflux Artifacts that people can read, compare, try, and annotate. Use when the user asks for an Artifact or wants a proposal, design alternatives, data report, interactive prototype, or acceptance walkthrough to review outside the chat. Also use to deliver or share work through Artiflux, follow Artiflux links and version or note references, reply to annotations, or listen for feedback in the current conversation.
---

# Artiflux

An Artifact keeps each version of the work together with its feedback. Someone opening the link without this conversation should know where to start, what to check, and how to point to a detail worth discussing.

For new work, write directly to `${ARTIFLUX_HOME:-$HOME/.artiflux}/work/<name>/`. An `index.html` or `index.md` needs no setup. Run `artiflux deliver DIR` when ready. Give the reader the stable URL. To revise, run `artiflux show NAME` and work in the associated directory.

Run `artiflux skill` for the complete workflow and topic list that match the installed CLI.
