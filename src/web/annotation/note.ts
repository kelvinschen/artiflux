import type { Annotation, Position } from '../../core/model.ts'
import { clock, when } from '../format.ts'

export type Note = Annotation & { number: number }

export function numbered(notes: Annotation[] = []): Note[] {
  return notes.map((note, i) => ({ ...note, number: i + 1 }))
}

const period = (start: number, end = start) => (end > start ? `${clock(start)}–${clock(end)}` : clock(start))
export function spotLabel(p: Position) {
  if (p.type === 'time') return period(p.start, p.end)
  if (p.type === 'element') return p.selector.split(' > ').at(-1)!
  if (p.type === 'json') return p.pointer || '/'
  if ('line' in p) {
    const range = p.line === p.end_line ? `L${p.line}` : `L${p.line}–L${p.end_line}`
    const cell = p.type === 'cell' ? p : p.type === 'markdown' ? p.cell : undefined
    return cell ? `${range} · ${cell.column_name || `C${cell.column + 1}`}` : range
  }
  const pct = (n: number) => `${Math.round(n * 100)}%`
  return (
    (p.time === undefined ? '' : `${period(p.time, p.end_time)} · `) +
    `${pct(p.rect.x)}, ${pct(p.rect.y)}` +
    (p.type === 'region' ? ` · ${pct(p.rect.width)} × ${pct(p.rect.height)}` : '')
  )
}

export const labelOf = (positions: Position[]) =>
  positions.length > 1 ? `${positions.length} 处选区` : positions[0] && spotLabel(positions[0])

export const signature = ({ author, created_at }: { author: string; created_at: string }) =>
  `${author === 'web' ? '网页' : author} · ${when(created_at)}`

/** Page context reaches the agent with the note, so the reviewer sees it too. */
export function contextOf(positions: Position[]) {
  const found = positions.flatMap((p) => ('context' in p && p.context ? [p.context] : []))
  return found.length ? JSON.stringify(found.length === 1 ? found[0] : found) : ''
}
