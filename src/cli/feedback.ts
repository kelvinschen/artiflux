import type { NodeRef } from '../core/inputs.ts'
import { elementSummary, excerpt, type Feedback, positionSummary, type WatchInput } from '../core/model.ts'

type InputNote = Extract<WatchInput, { type: 'note' }>['notes'][number]

function nodeLabel(n: NodeRef) {
  const file = n.page
    ? n.page.path + (n.page.search ?? '') + (n.page.hash ? `#${n.page.hash}` : '')
    : (n.file ?? '') + (n.subpath ?? '')
  return [`#${n.id}`, file, n.width && n.height && `${n.width}×${n.height}`].filter(Boolean).join(' ')
}

export function location(p: InputNote['positions'][number]) {
  return [p.node && nodeLabel(p.node), detail(p)].filter(Boolean).join(' ')
}

function detail(p: InputNote['positions'][number]) {
  if (p.type === 'canvas_point') return `canvas ${p.x},${p.y}`
  if (p.type === 'canvas_region') {
    const { x, y, width, height } = p.rect
    return [`canvas ${x},${y} ${width}×${height}`, ...(p.nodes ?? []).map(nodeLabel)].join(' · ')
  }
  if ('line' in p) {
    const range = p.line === p.end_line ? p.line : `${p.line}-${p.end_line}`
    if (p.type === 'markdown_image') return `${range}  image ${p.image}`
    return `${range}${p.column_name ? ` [${p.column_name}]` : ''}`
  }
  if (p.type === 'json') return `#${p.pointer || '/'}`
  if (p.type === 'element') return elementSummary(p).selector
  const time = (a: number, b?: number) => (b && b > a ? `${a}–${b}s` : `${a}s`)
  if (p.type === 'time') return time(p.start, p.end)
  const { x, y, width, height } = p.rect
  const pct = (n: number) => `${Math.round(n * 100)}%`
  return [
    p.time === undefined ? '' : time(p.time, p.end_time),
    `${p.type} ${pct(x)},${pct(y)}`,
    p.type === 'region' ? `${pct(width)}×${pct(height)}` : '',
  ]
    .filter(Boolean)
    .join(' ')
}

const indent = (s: string) => s.replaceAll('\n', '\n    ')
const short = (ref: string) => ref.split('/')[1]

function noteLines(note: InputNote, ...labels: (string | false)[]) {
  const [first] = note.positions
  const separator =
    !first || (!first.node && first.type === 'json') ? '' : !first.node && 'line' in first ? ':' : ' '
  const at = (note.target ?? '') + separator + note.positions.map(location).join(', ')
  const title = note.title !== note.note_ref.split('/')[0] && note.title
  const lines = ['', [short(note.note_ref), title, at, ...labels].filter(Boolean).join('  ')]
  for (const p of note.positions) {
    const quote = p.type === 'element' ? elementSummary(p).quote : 'quote' in p && p.quote
    if (quote) lines.push(`  > ${quote.replaceAll('\n', '\n  > ')}`)
    if ('context' in p && p.context) lines.push(`  context ${excerpt(JSON.stringify(p.context))}`)
  }
  lines.push(`  ${indent(note.text) || '[withdrawn]'}`)
  if (note.screenshot) {
    const { width, height } = note.screenshot
    const label = first?.type === 'element' ? 'Context PNG' : 'PNG'
    lines.push(`  ${label} ${width}×${height}  ${note.screenshot_file ?? `artiflux show ${note.note_ref}`}`)
  }
  return lines
}

export function discussion(data: Feedback) {
  const { annotations, ref, latest_ref } = data
  const open = !ref.includes('/')
  const thread = ref.includes('/note@')
  const version = open ? latest_ref : thread ? annotations[0].ref : ref
  const author = annotations.every((n) => n.author === annotations[0].author) && annotations[0]?.author
  const count = annotations.length
  const lines = [
    [version, `${count} ${open ? 'open' : count === 1 ? 'note' : 'notes'}`, author].filter(Boolean).join(' · '),
  ]
  for (const n of annotations) {
    const positions = n.positions.map((p) => positionSummary(p, thread))
    lines.push(
      ...noteLines({ ...n, positions }, n.ref !== version && short(n.ref), !author && n.author, !open && n.status),
    )
    if (open) {
      const reply = n.replies.findLast((r) => r.text)
      if (reply?.text) lines.push(`  ↳ ${reply.author}  ${indent(reply.text)}`)
    } else {
      for (const r of n.replies) {
        const action = r.action === 'reply' ? '' : ` · ${r.action}`
        lines.push(`  ↳ ${r.author}${action}  ${indent(r.text ?? '')}`.trimEnd())
      }
    }
  }
  for (const r of data.results ?? [])
    lines.push('', `${r.ref}  ${r.author}  ${r.created_at}  ${r.target}  ${r.key}  ${JSON.stringify(r.payload)}`)
  return lines
}

export function notice(input: WatchInput) {
  const title = `${input.ref} · ${input.author}`
  if (input.type === 'result')
    return [`${title} · result`, `${input.target}  ${input.key}  ${JSON.stringify(input.payload)}`]
  if (input.type === 'reply')
    return [`${title} · reply`, `${short(input.note_ref)}  ${input.status}`, `  ${indent(input.text)}`]
  return [
    `${input.ref} · ${input.notes.length} new · ${input.author}`,
    ...input.notes.flatMap((note) => noteLines(note)),
  ]
}
