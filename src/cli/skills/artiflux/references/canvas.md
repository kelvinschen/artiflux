# Review related material together

Use the `file`, `text` and `group` subset of JSON Canvas 1.0. Write `index.canvas` at the delivery root. Deliver it together with its assets. The canvas uses one View regardless of the number of nodes.

Show the key states side by side. For example, show the fares for two and four passengers up front, then let readers adjust either count. If motion helps explain a transition, consider letting the reader play it on demand.

## Place the content

Give each node a stable, unique ID and integer coordinates. Width and height must be positive. Negative coordinates work. List back layers first. Use Markdown text for instructions and links, files for local content, and groups for labelled boundaries and color. Include an SVG or HTML file when the relationships themselves need a diagram. For example, put the following file alongside `ticket.html` and `colors.svg`.

```json
{
  "nodes": [
    { "id": "colors", "type": "file", "file": "colors.svg", "x": -340, "y": 0, "width": 300, "height": 240 },
    {
      "id": "guide",
      "type": "text",
      "text": "Check the fare for [four passengers](index.canvas#family).",
      "x": -340,
      "y": 260,
      "width": 300,
      "height": 120
    },
    {
      "id": "pair",
      "type": "file",
      "file": "ticket.html",
      "subpath": "#party-2",
      "x": 0,
      "y": 0,
      "width": 360,
      "height": 528
    },
    {
      "id": "family",
      "type": "file",
      "file": "ticket.html",
      "subpath": "#party-4",
      "x": 460,
      "y": 0,
      "width": 360,
      "height": 528
    }
  ]
}
```

File paths start at the delivery root, even in a nested canvas. File nodes can also contain Markdown, images, tables, JSON, audio or video. Reviewers can move the viewport and annotate the composition. You control layout. Generate repeated positions with a loop if useful.

## Run and link pages

HTML runs immediately. Each board's width and height define its CSS viewport. Zooming the canvas or focusing a board scales the live page without changing that viewport. For a responsive booking flow alongside this overview, list `index.canvas` and `booking.html` as separate Views in `artiflux.json`.

Read `location.hash` in the page to set its initial state. A fragment such as `#party-4` only has the meaning your page gives it. Each instance has its own live state. Use distinct keys for independent `localStorage` drafts. Set annotation context as values change, for example `window.artiflux?.setContext({ passengers })`. Result keys are shared across the Artifact.

- `#details` stays in the page.
- `seats.html` opens a file inside the current board. Include that file in the delivery.
- `index.canvas#family` pans to the existing node and keeps both instances alive. Linking back to `index.canvas` fits the entire canvas.

Use ordinary HTML or Markdown links relative to the file containing them. For inline text, use the canvas directory. Check the layout and links with `artiflux preview DIR`. To test a note or a Result, use an isolated delivery.
