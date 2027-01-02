import { ChevronDown, GripVertical, Layers, MessageSquarePlus, MousePointer2 } from 'lucide-react'
import { type CSSProperties, type ReactNode, useEffect, useEffectEvent, useRef, useState } from 'react'
import { format, type View } from '../core/model.ts'
import { Button } from './ui/index.tsx'
import { dockIdleMs } from './ui/tokens.ts'
import { Views } from './Views.tsx'
import './Dock.css'

const home = { x: 0.5, y: 1 }
const clamp = (n: number) => Math.min(1, Math.max(0, n))

export function Dock({
  views,
  file,
  onChoose,
  marking,
  count,
  editing,
  children,
}: {
  views: View[]
  file: string
  onChoose: (path: string) => void
  marking: boolean
  count: number
  editing: boolean
  children: ReactNode
}) {
  const node = useRef<HTMLElement>(null)
  const [position, place] = useState(home)
  const [folded, fold] = useState(false)
  const [hover, setHover] = useState(false)
  const [focused, setFocused] = useState(false)
  const [dragging, setDragging] = useState(false)
  const start = useRef<{ x: number; y: number; origin: typeof home; moved: boolean }>(null)
  const selected = views.findIndex((v) => v.path === file)

  useEffect(() => {
    if (marking || count) fold(false)
  }, [marking, count])

  useEffect(() => {
    if (editing || dragging) return
    if (!folded && (hover || focused || marking || count)) return
    if (folded && !hover) return
    const timer = setTimeout(() => fold(!folded), folded ? 260 : dockIdleMs)
    return () => clearTimeout(timer)
  }, [folded, hover, focused, dragging, editing, marking, count, file])

  const step = useEffectEvent((e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
    if (marking || editing || dragging || document.querySelector('[role="dialog"]')) return
    const target = e.target
    if (!(target instanceof HTMLElement)) return
    // Only the dock and the reading surface own View navigation. Leave focused controls alone.
    if (!node.current!.contains(target)) {
      if (target !== document.body && !target.matches('.stage > [tabindex]')) return
      if (target.scrollWidth > target.clientWidth && getComputedStyle(target).overflowX === 'auto') return
    }
    e.preventDefault()
    const next =
      e.key === 'ArrowLeft' ? (selected > 0 ? selected : views.length) - 1 : (selected + 1) % views.length
    fold(false)
    target.closest('.views-list')?.querySelectorAll('button')[next].focus()
    onChoose(views[next].path)
  })
  useEffect(() => {
    if (views.length < 2) return
    window.addEventListener('keydown', step)
    return () => window.removeEventListener('keydown', step)
  }, [views.length])

  // Fractions of the available travel keep both sizes inside a resizing viewer.
  function move(from: typeof home, dx: number, dy: number) {
    const dock = node.current!
    const bounds = dock.parentElement!
    const width = bounds.clientWidth - dock.offsetWidth
    const height = bounds.clientHeight
    place({
      x: width > 0 ? clamp(from.x + dx / width) : from.x,
      y: height > 0 ? clamp(from.y + dy / height) : from.y,
    })
  }

  if (views.length < 2 && !children) return null
  const split = views.length > 1 && !!children
  return (
    <div
      className="dock-area"
      data-video={views.some((v) => format(v.path) === 'video') || undefined}
      data-canvas={views.some((v) => format(v.path) === 'canvas') || undefined}
    >
      <section
        className="dock"
        aria-label="悬浮功能区"
        ref={node}
        inert={editing}
        data-split={split || undefined}
        data-folded={folded || undefined}
        data-dragging={dragging || undefined}
        data-marking={marking || undefined}
        style={{ '--x': `${position.x * 100}%`, '--y': `${position.y * 100}%` } as CSSProperties}
        onPointerEnter={(e) => setHover(e.pointerType === 'mouse' && !e.buttons)}
        onPointerLeave={() => setHover(false)}
        onFocus={(e) => setFocused(e.target.matches(':focus-visible') || !e.currentTarget.contains(e.target))}
        onBlur={() => setFocused(false)}
      >
        <span className="dock-skin" aria-hidden>
          {split && (
            <svg className="sr" aria-hidden="true">
              <filter id="dock-join">
                <feGaussianBlur in="SourceAlpha" stdDeviation="6" />
                <feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 22 -12" />
                <feComposite in2="SourceGraphic" operator="over" />
              </filter>
            </svg>
          )}
        </span>
        <Button
          className="dock-handle"
          aria-expanded={!folded}
          aria-label={folded ? '展开功能区' : '收起功能区'}
          aria-description={`${views.length > 1 ? '左右方向键切换入口，' : ''}拖动或按 Shift 加方向键移动，Home 键回到底部中央`}
          title={folded ? '展开功能区 · 拖动移位' : '收起功能区 · 拖动移位'}
          onPointerDown={(e) => {
            if (e.button !== 0 || !e.isPrimary) return
            setHover(false)
            setDragging(true)
            e.currentTarget.setPointerCapture(e.pointerId)
            start.current = { x: e.clientX, y: e.clientY, origin: position, moved: false }
          }}
          onPointerMove={(e) => {
            if (!start.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return
            const dx = e.clientX - start.current.x
            const dy = e.clientY - start.current.y
            if (!start.current.moved && Math.hypot(dx, dy) < 5) return
            start.current.moved = true
            move(start.current.origin, dx, dy)
          }}
          onPointerUp={(e) => {
            if (!start.current || start.current.moved || !e.currentTarget.hasPointerCapture(e.pointerId)) return
            setHover(folded && e.pointerType === 'mouse')
            fold(!folded)
          }}
          onLostPointerCapture={() => {
            start.current = null
            setDragging(false)
          }}
          onClick={(e) => {
            if (e.detail) return
            setHover(false)
            fold(!folded)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
            const delta = { ArrowLeft: [-32, 0], ArrowRight: [32, 0], ArrowUp: [0, -32], ArrowDown: [0, 32] }[
              e.key
            ]
            if (e.key === 'Home' && !e.shiftKey) place(home)
            else if (e.shiftKey && delta) move(position, delta[0], delta[1])
            else return
            e.preventDefault()
          }}
        >
          <span className="grip">
            <GripVertical />
            <ChevronDown />
          </span>
        </Button>
        <span className="miniature" aria-hidden>
          {!count &&
            views.length > 1 &&
            views.length <= 5 &&
            views.map((view) => <i key={view.path} data-current={view.path === file || undefined} />)}
          {marking ? <MousePointer2 /> : children ? <MessageSquarePlus /> : <Layers />}
          {count > 0 && <b>{count}</b>}
        </span>
        <div className="dock-actions" inert={folded} aria-hidden={folded}>
          <Views views={views} selected={selected} onChoose={onChoose} />
          {children}
        </div>
      </section>
    </div>
  )
}
