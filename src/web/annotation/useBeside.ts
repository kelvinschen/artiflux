import { autoUpdate, flip, type Middleware, offset, shift, useFloating } from '@floating-ui/react-dom'
import { type RefObject, useLayoutEffect, useMemo, useState } from 'react'
import { space } from '../ui/tokens.ts'
import type { Pick } from './surface.ts'

const gap = space(10)

/** A selection that fills the window leaves no side for the editor, so the pointer takes its place. */
const orPointer = ({ x, y }: Pick): Middleware => ({
  name: 'orPointer',
  options: [x, y],
  fn({ rects: { reference: box, floating } }) {
    const fills =
      box.y < 2 * gap &&
      box.y + box.height > innerHeight - 2 * gap &&
      Math.max(box.x, innerWidth - box.x - box.width) < floating.width + 2 * gap
    return fills ? { reset: { rects: { floating, reference: { x, y, width: 0, height: 0 } } } } : {}
  },
})

/** Level with the pointer rather than the middle of the selection. */
const levelWith = ({ x, y }: Pick) =>
  offset(
    ({ placement, rects: { reference: box, floating } }) => ({
      mainAxis: gap,
      crossAxis:
        placement === 'top' || placement === 'bottom'
          ? x - box.x - box.width / 2
          : y - 32 - box.y + (floating.height - box.height) / 2,
    }),
    [x, y],
  )

/**
 * Where the floating editor goes: next to its selection, on the side the pointer ended on if there is room.
 * Without room on any side it covers as little as it can, and never leaves the window.
 */
export function useBeside(pick: Pick, content: RefObject<HTMLElement | null>, closing?: boolean) {
  const { x, y, box = new DOMRect(x, y, 0, 0), above } = pick
  const reference = useMemo(() => ({ getBoundingClientRect: () => box }), [pick])
  const bounds = () => ({
    padding: gap,
    boundary: above && { x: 0, y: 0, width: innerWidth, height: above.getBoundingClientRect().top },
  })
  // Drawn upwards, a selection ends at its top. A single line has no direction.
  const upwards = box.height > 32 && box.y > 0 && y < box.y + box.height / 2
  const { refs, floatingStyles } = useFloating({
    strategy: 'fixed',
    transform: false,
    placement: upwards ? 'top' : 'bottom',
    elements: { reference },
    middleware: [
      orPointer(pick),
      levelWith(pick),
      // The order matters: shifting first would hide that a side has no room.
      flip(() => ({ ...bounds(), crossAxis: false, fallbackAxisSideDirection: 'end' }), [above]),
      shift(() => ({ ...bounds(), crossAxis: true }), [above]),
    ],
    whileElementsMounted: autoUpdate,
  })
  // The side is chosen for the full height, while the editor is still unfolding.
  const [minHeight, setHeight] = useState<number>()
  useLayoutEffect(() => {
    if (closing) return
    const node = content.current!
    const measure = () => setHeight(node.offsetHeight)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [closing])
  return { ref: refs.setFloating, style: { ...floatingStyles, minHeight } }
}
