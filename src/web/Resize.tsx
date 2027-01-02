import { useLayoutEffect, useRef, useState } from 'react'
import './Resize.css'

const name = '--notes-width'
const min = 280

export function Resize() {
  const node = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(() => Number(localStorage.getItem(name)) || undefined)
  const [now, setNow] = useState(min)
  const [dragging, setDragging] = useState(false)
  const max = Math.round(innerWidth * 0.45)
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
      aria-label="调整标注栏宽度"
      aria-orientation="vertical"
      aria-valuenow={now}
      aria-valuemin={min}
      aria-valuemax={max}
      data-dragging={dragging || undefined}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        setDragging(true)
      }}
      onPointerMove={(e) => {
        if (!dragging) return
        resize(panel().right - e.clientX)
      }}
      onLostPointerCapture={() => setDragging(false)}
      onDoubleClick={() => setWidth(undefined)}
      onKeyDown={(e) => {
        const direction = { ArrowLeft: -16, ArrowRight: 16 }[e.key]
        if (!direction) return
        e.preventDefault()
        resize(now - direction)
      }}
    />
  )
}
