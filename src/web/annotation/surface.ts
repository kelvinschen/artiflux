import type { RefObject } from 'react'
import type { Position, Revision } from '../../core/model.ts'
import type { CanvasGesture } from '../messages.ts'
import type { Visit } from '../useDelivery.ts'
import type { Note } from './note.ts'

export function markShortcut(e: KeyboardEvent) {
  if (e.key.toLowerCase() !== 'a' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false
  if (e.repeat || e.isComposing || e.defaultPrevented) return false
  if (
    e.target instanceof Element &&
    e.target.closest('input:not([type="range"]), textarea, select, [contenteditable]')
  )
    return false
  return !document.querySelector('[role="dialog"]')
}

export type Pick = {
  x: number
  y: number
  box?: DOMRect
  positions: Position[]
  png?: string
  contextImage?: Promise<string | undefined>
  /** Shift adds more positions to this one. */
  extendable?: boolean
  /** The floating editor stays above this element. */
  above?: Element
  /** What else can be done with this selection. */
  hint?: string
}
export type Focus = { note: Note; spot?: Position }

/**
 * What a viewer needs to take part in annotating: it turns gestures into positions and shows
 * positions on its content. An element that adjusts an open selection carries `data-adjusts`,
 * 'drag' when any press does and 'shift' when only a press with that key does.
 */
export type Surface = {
  view: Revision
  canvas?: {
    focused: boolean
    gesture: (frame: HTMLIFrameElement, gesture: CanvasGesture, port?: MessagePort) => void
  }
  file: string
  mark: boolean
  /** Marking began from the keyboard, so the keyboard also chooses what to mark. */
  keys: boolean
  selection?: Pick
  focus?: Focus
  pins: Note[]
  mode: 'readonly' | 'review'
  scroll?: Visit['scroll']
  frameScroll: RefObject<Visit['scroll']>
  onPick: (pick: Pick, extend?: boolean) => void
  onFocus: (n: Note, i?: number) => void
  onCancel: () => void
}
