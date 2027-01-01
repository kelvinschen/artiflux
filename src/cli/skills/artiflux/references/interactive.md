# Interactive pages

Open on a scenario the reviewer can try immediately. When comparing variants, keep the data and viewport constant and preserve the reader's inputs as they switch. Give each action visible feedback near the control. Check that the page still works with the annotation sidebar open.

Keep text and controls as distinct HTML elements so people can point to the exact price, label, or action. Artiflux already handles comments and screenshots. Ordinary pages need no SDK.

The HTML sandbox has an opaque origin. Use relative paths to files inside the delivered directory. Inline scripts, modules and local fetches work. Network dependencies are blocked. Storage lasts for the page lifetime.

## When the page changes state

If the same element can mean different things, call `window.artiflux?.setContext({ train: selectedTrain.id, theme })` when the view changes. Include just enough information to reproduce the view. This attaches context to later annotations without submitting feedback. Exclude secrets.

## When the reviewer needs to send a structured answer

For a choice such as “Which layout should we ship?”, call `await window.artiflux.submit('choice', payload)` on an explicit user action. Use descriptive JSON fields and units. The reviewer confirms each submission independently. A cancelled or busy review returns false. For the same version, file and key, each reviewer keeps their latest answer.

Live previews and standalone pages have no `window.artiflux`. Let the reviewer try the controls and copy the result locally. Test confirmation and cancellation on an isolated local delivery to keep test answers out of the real review.

## Diagrams

In Mermaid flowcharts, give groups and nodes ASCII IDs with bracketed text and spaces around arrows, such as `a[用户] --> b[系统]`.
