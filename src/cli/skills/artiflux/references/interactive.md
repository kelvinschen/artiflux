# Interactive pages

The HTML sandbox has an opaque origin. Use relative paths to files inside the delivered directory. Inline scripts, modules and local fetches work. Network dependencies are blocked. Storage lasts for the page lifetime. Ordinary pages need no SDK.

On an explicit user action, call `await window.artiflux.submit('choice', payload)` with descriptive JSON fields and units. The reviewer confirms each submission independently. A cancelled or busy review returns false. For the same version, file and key, each reviewer keeps their latest answer. Support standalone export when the page runs outside Artiflux.

Use `window.artiflux?.setContext({ sampleId: 'night-028' })` to attach contextual data to later selections without creating feedback. Exclude secrets.

In Mermaid flowcharts, give groups and nodes ASCII IDs with bracketed text and spaces around arrows, such as `a[用户] --> b[系统]`.
