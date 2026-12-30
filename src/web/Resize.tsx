import { useLayoutEffect, useRef, useState } from 'react'
import './Resize.css'

interface Props {
  label: string
  /** The custom property that holds the width. It is also the name it is remembered by. */
  name: '--files-width' | '--notes-width'
  /** The side of the panel this edge is on. */
  edge: 'left' | 'right'
  min: number
  /** Largest share of the window, as in the panel's styles. */
  share: number
}

/** The movable edge of a side panel. A double-click brings back the default width. */
export function Resize({ label, name, edge, min, share }: Props) {
  const node = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(() => Number(localStorage.getItem(name)) || undefined)
  const [now, setNow] = useState(min)
  const [dragging, setDragging] = useState(false)
  const max = Math.round(innerWidth * share)
  const panel = () => node.current!.parentElement!.getBoundingClientRect()
  function resize(next: number) {
    setWidth(Math.round(Math.max(min, Math.min(max, next))))
  }
  useLayoutEffect(() => {
    const { style } = document.documentElement
    if (width) {
      style.setProperty(name, `${width}px`)
      localStorage.setItem(name, String(width))
    } else {
      style.removeProperty(name)
      localStorage.removeItem(name)
    }
    setNow(width ?? Math.round(panel().width))
  }, [width])
  return (
    // biome-ignore lint/a11y/useSemanticElements: an <hr> cannot be moved
    <div
      ref={node}
      className="resize"
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation="vertical"
      aria-valuenow={now}
      aria-valuemin={min}
      aria-valuemax={max}
      data-edge={edge}
      data-dragging={dragging || undefined}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        setDragging(true)
      }}
      onPointerMove={(e) => {
        if (!dragging) return
        const { left, right } = panel()
        resize(edge === 'right' ? e.clientX - left : right - e.clientX)
      }}
      onLostPointerCapture={() => setDragging(false)}
      onDoubleClick={() => setWidth(undefined)}
      onKeyDown={(e) => {
        const direction = { ArrowLeft: -16, ArrowRight: 16 }[e.key]
        if (!direction) return
        e.preventDefault()
        resize(now + (edge === 'right' ? direction : -direction))
      }}
    />
  )
}
