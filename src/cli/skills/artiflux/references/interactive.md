# Interactive pages

Open on a scenario the reviewer can try immediately. When comparing variants, keep the data and viewport constant and preserve the reader's inputs as they switch. Give each action visible feedback near the control. Check that the page still works with the annotation sidebar open.

Keep text and controls as distinct HTML elements so people can point to the exact price, label, or action. Artiflux already handles comments and screenshots. Ordinary pages need no SDK.

The HTML sandbox has an opaque origin. Use relative paths to files inside the delivered directory. Inline scripts, modules and local fetches work. Network dependencies are blocked. Use relative links to jump to another View or supporting document. The reader can return to the source page.

## Drafts on this device

Use `localStorage` to keep unfinished work through View changes, refreshes and new versions. The current browser, site, signed-in user and Artifact define the storage scope. All Views and versions of that Artifact share it. Keep stable identifiers for selected records. Prefix keys yourself if variants should be independent. Drafts stay on this device.

If the same element can mean different things, call `window.artiflux?.setContext({ train: selectedTrain.id, theme })` when the state changes. Use `null` to clear it. Include only what helps reproduce later annotations. Exclude secrets.

## Submitting structured answers

When the agent needs exact data such as the IDs of 24 selected photos, let the page decide when to call `submit`. Use one meaningful action like “Finish selection”. The host saves the value directly. Show success or failure near that action and keep input on failure.

```js
const saved = await window.artiflux.submit('selection', { ids })
status.textContent = saved ? 'Selection saved' : 'Save failed. Try again.'
```

Use a nonblank key of at most 128 characters and a JSON payload. Keep the request under 128 KiB. The latest successful submission for this Artifact and key is shared across Views, versions, devices and reviewers. Choose a different key for an incompatible schema. The agent reads current results with `artiflux annotate NAME`.

Use `await window.artiflux.getResult('selection')` to load the submitted payload. A missing key returns `null`. Handle a rejected read separately. Decide how a local draft takes precedence so a slow read cannot overwrite edits. Inspect the payload before applying it to a newer version.

Live previews and standalone pages have no `window.artiflux`. Keep local interactions usable there. Test submission, failure and reload on an isolated delivery to keep test answers out of the real review.

## Diagrams

In Mermaid flowcharts, give groups and nodes ASCII IDs with bracketed text and spaces around arrows, such as `a[用户] --> b[系统]`.
