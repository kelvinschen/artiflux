import { dequal } from 'dequal/lite'
import type { Position, Revision } from '../../core/model.ts'
import type { Note } from './note.ts'

export type Pick = {
  kind: 'note'
  x: number
  y: number
  box?: DOMRect
  positions: Position[]
  png?: string
  /** Shift adds more positions to this one. */
  extendable?: boolean
  /** Controls that adjust this selection. The floating editor stays above them. */
  controls?: Element
}
/** A value the page proposes. Only the reviewer can confirm it. */
export type Result = { kind: 'result'; key: string; payload: unknown; answer: (saved: boolean) => void }
export type Editor = Pick | Result
export type Focus = { note: Note; spot?: Position }

/**
 * What a viewer needs to take part in annotating: it turns gestures into positions and shows
 * positions on its content. An element that adjusts an open selection carries `data-adjusts`,
 * 'drag' when any press does and 'shift' when only a press with that key does.
 */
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

export function extendPick(current: Pick | undefined, next: Pick, extend = false) {
  if (!current || !extend) return next
  const picked = next.positions[0]
  const match = current.positions.findIndex((p) => dequal(p, picked))
  const positions = match < 0 ? [...current.positions, picked] : current.positions.filter((_, i) => i !== match)
  return positions.length ? { ...next, positions } : undefined
}
