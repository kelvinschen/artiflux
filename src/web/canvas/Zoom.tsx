import { Popover } from '@base-ui/react/popover'
import { Minus, Plus } from 'lucide-react'
import { type ReactNode, useEffect, useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Tool } from '../ui/index.tsx'
import { dockIdleMs, space } from '../ui/tokens.ts'

export function Zoom({
  corner,
  percent,
  scale,
  fit,
}: {
  corner: HTMLElement
  percent: number
  scale: (factor: number) => void
  fit: () => void
}) {
  const [compact, setCompact] = useState(false)

  useLayoutEffect(() => {
    const stage = corner.parentElement!
    const actions = stage.querySelector<HTMLElement>('.dock-actions')
    function measure() {
      // The actions keep their width when folded. Idle folding must not dismiss an open menu.
      const besideDock = (stage.clientWidth - (actions?.offsetWidth ?? 0)) / 2 - space(8)
      const available = corner.clientHeight < 120 ? Math.min(besideDock, corner.clientWidth) : besideDock
      // Match the View picker breakpoint and leave a 12px inset plus an 8px gap around the touch controls.
      setCompact(stage.clientWidth <= 560 + 2 * space(12) || available < 120 + space(20))
    }
    const observer = new ResizeObserver(measure)
    observer.observe(stage)
    observer.observe(corner)
    if (actions) observer.observe(actions)
    measure()
    return () => observer.disconnect()
  }, [corner])

  const minus = (
    <Tool label="缩小画布" onClick={() => scale(0.8)}>
      <Minus />
    </Tool>
  )
  const plus = (
    <Tool label="放大画布" onClick={() => scale(1.25)}>
      <Plus />
    </Tool>
  )
  return createPortal(
    compact ? (
      <Popover.Root>
        <Popover.Trigger className="canvas-zoom" aria-label={`画布缩放 ${percent}%`} openOnHover closeDelay={200}>
          {percent}%
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner side="top" align="end" sideOffset={space(8)} collisionPadding={space(8)}>
            <Popover.Popup className="zoom-controls options" aria-label="画布缩放">
              {minus}
              <Popover.Close className="icon" aria-label="查看全图" onClick={fit}>
                全图
              </Popover.Close>
              {plus}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    ) : (
      <ZoomBar percent={percent} fit={fit}>
        {minus}
        {plus}
      </ZoomBar>
    ),
    corner,
  )
}

function ZoomBar({ percent, fit, children }: { percent: number; fit: () => void; children: ReactNode }) {
  const [folded, fold] = useState(false)
  const [hover, setHover] = useState(false)
  const [focused, setFocused] = useState(false)
  useEffect(() => {
    if (hover || focused) return fold(false)
    if (folded) return
    const timer = setTimeout(() => fold(true), dockIdleMs)
    return () => clearTimeout(timer)
  }, [hover, focused, folded, percent])

  return (
    <section
      className="canvas-zoom zoom-controls"
      aria-label="画布缩放"
      data-folded={folded || undefined}
      onPointerEnter={(e) => setHover(e.pointerType === 'mouse' && !e.buttons)}
      onPointerLeave={() => setHover(false)}
      onFocus={(e) => setFocused(e.target.matches(':focus-visible'))}
      onBlur={() => setFocused(false)}
    >
      <Tool
        label="查看全图"
        aria-description={`当前缩放 ${percent}%`}
        onClick={({ nativeEvent }) => {
          if (folded && nativeEvent instanceof PointerEvent && nativeEvent.pointerType === 'touch')
            return fold(false)
          fit()
        }}
      >
        {percent}%
      </Tool>
      <div className="zoom-steps" inert={folded}>
        {children}
      </div>
    </section>
  )
}
