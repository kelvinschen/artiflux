# Share or continue team work

Use `artiflux login` to see signed-in sites. If authorization is missing, have the user run `artiflux login URL` and approve the code in their browser. Keep credentials out of chat. Use a full link on another machine. If names overlap, use the complete link or ID.

Preview with `artiflux share NAME URL`. Check the destination, versions, feedback and all filenames, including files deleted in later versions. All team members can see this history and future deliveries. Add `--yes` only when the user has explicitly asked to share. If interrupted, repeat the same command. An already shared Artifact returns its link.

On NAME_TAKEN, inspect the conflicting title or use `artiflux show LINK`. If the two are independent, choose a more specific name and preview `artiflux share ID URL --as NEW-NAME`. Confirm with the same arguments and --yes. After success use NEW-NAME on both sites and keep the directory in place. If continuing the team's existing work instead, use another directory. Ask only when you cannot determine which history the user intends to continue.

Use `artiflux deliver DIR` in an associated workspace. For a new directory, a worktree or a shared temporary directory, specify `--to NAME` or the team link. Use a fresh temporary path per task.

If the team version differs, inspect additions, edits and deletions. Compare with `artiflux diff NAME/v3 NAME/v4`. Preserve team changes and rebuild if needed. After reviewing v4, use `artiflux deliver DIR --to NAME/v4`. If someone delivered again, inspect the new differences before changing the pinned version. Ask the user only about conflicting intent.

On an explicit cleanup request, use `artiflux list` or `artiflux list --size` to identify the targets. Run `artiflux remove NAME OTHER-NAME` with explicit names, IDs or whole Artifact links. Check each receipt, including partial failures. This affects everyone with access and preserves the working directory. Use `artiflux list --trash` and `artiflux restore NAME` to recover the same links, versions, discussions and results within 30 days. On the team server, only the original sharer or an administrator can remove or restore.
