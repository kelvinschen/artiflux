import { dequal } from 'dequal/lite'
import type { Annotation, Position, Revision } from '../core/model.ts'
import type { ProposedResult } from './client.ts'

export type Pick = { kind: 'note'; x: number; y: number; box?: DOMRect; positions: Position[]; png?: string }
export type Editor = Pick | ({ kind: 'result'; answer: (saved: boolean) => void } & ProposedResult)
export type Note = Annotation & { number: number }
export type Focus = { note: Note; spot?: Position }
export type Surface = {
  view: Revision
  file: string
  mark: boolean
  /** Marking began from the keyboard, so the keyboard also chooses what to mark. */
  keys: boolean
  selection?: Pick
  focus?: Focus
  pins: Note[]
  readonly: boolean
  onPick: (pick: Pick, extend?: boolean) => void
  onFocus: (n: Note, i?: number) => void
  onCancel: () => void
}

export function numbered(notes: Annotation[] = []): Note[] {
  return notes.map((note, i) => ({ ...note, number: i + 1 }))
}
export function spotLabel(p: Position) {
  if (p.type === 'element') return p.selector.split(' > ').at(-1)!
  if (p.type === 'json') return p.pointer || '/'
  if ('line' in p) {
    const range = p.line === p.end_line ? `L${p.line}` : `L${p.line}–L${p.end_line}`
    const cell = p.type === 'cell' ? p : p.type === 'markdown' ? p.cell : undefined
    return cell ? `${range} · ${cell.column_name || `C${cell.column + 1}`}` : range
  }
  const pct = (n: number) => `${Math.round(n * 100)}%`
  return (
    `${pct(p.rect.x)}, ${pct(p.rect.y)}` +
    (p.type === 'region' ? ` · ${pct(p.rect.width)} × ${pct(p.rect.height)}` : '')
  )
}

export const verdicts = { approved: '已通过', changes_requested: '需修改' }

export const when = (time: string) =>
  new Date(time).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
export const signature = ({ author, created_at }: { author: string; created_at: string }) =>
  `${author === 'web' ? '网页' : author} · ${when(created_at)}`

/** Page context reaches the agent with the note, so the reviewer sees it too. */
export function contextOf(positions: Position[]) {
  const found = positions.flatMap((p) => ('context' in p && p.context ? [p.context] : []))
  return found.length ? JSON.stringify(found.length === 1 ? found[0] : found) : ''
}

export function format(file: string) {
  if (/\.html?$/i.test(file)) return 'html'
  if (/\.(md|markdown)$/i.test(file)) return 'markdown'
  if (/\.(png|webp|jpe?g|avif|gif|svg|ico|bmp)$/i.test(file)) return 'image'
  if (/\.(json|csv|tsv)$/i.test(file)) return 'data'
  if (
    /\.(pdf|zip|tar|gz|xls[x]?|doc[x]?|ppt[x]?|mp4|webm|mov|woff2?|otf|ttf|wasm|bin|mp3|wav|7z|rar)$/i.test(file)
  )
    return 'binary'
  return 'text'
}

export function hasSource(file: string) {
  const kind = format(file)
  return kind !== 'binary' && (kind !== 'image' || /\.svg$/i.test(file))
}

export function scrollBehavior(): ScrollBehavior {
  return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
}

export function extendPick(current: Pick | undefined, next: Pick, extend = false) {
  if (!current || !extend) return next
  const picked = next.positions[0]
  const match = current.positions.findIndex((p) => dequal(p, picked))
  const positions = match < 0 ? [...current.positions, picked] : current.positions.filter((_, i) => i !== match)
  return positions.length ? { ...next, positions } : undefined
}
