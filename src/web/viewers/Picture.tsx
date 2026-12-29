import { Minus, Plus, Scaling } from 'lucide-react'
import { type CSSProperties, type PointerEvent, useLayoutEffect, useRef, useState } from 'react'
import type { Position } from '../../core/model.ts'
import { cropImage } from '../capture.ts'
import { type Surface, scrollBehavior } from '../review.ts'
import { Button, Tool } from '../ui/index.tsx'

type Visual = Extract<Position, { type: 'point' | 'region' }>
function visual(spot?: Position): spot is Visual {
  return spot?.type === 'region' || spot?.type === 'point'
}
function style({ rect: r }: Visual): CSSProperties {
  return { left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.width * 100}%`, height: `${r.height * 100}%` }
}

export function Picture({ surface: s, src }: { surface: Surface; src: string }) {
  const root = useRef<HTMLDivElement>(null)
  const img = useRef<HTMLImageElement>(null)
  const [zoom, setZoom] = useState<number>()
  const [fit, setFit] = useState(0)
  const [error, setError] = useState(false)
  const [drag, setDrag] = useState<Visual>()
  const [flash, setFlash] = useState<Visual>()
  const start = useRef<{ x: number; y: number; left: number; top: number } | null>(null)
  const ratio = zoom ?? fit
  const graphic = img.current
  const svg = /\.svg$/i.test(s.file)
  function resize() {
    if (!root.current || !img.current?.naturalWidth) return
    const { clientWidth: w, clientHeight: h } = root.current
    setFit(Math.min((w - 32) / img.current.naturalWidth, (h - 40) / img.current.naturalHeight, svg ? 4 : 1))
  }
  useLayoutEffect(() => {
    const observer = new ResizeObserver(resize)
    observer.observe(root.current!)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (!fit || !visual(s.focus?.spot)) return
    const spot = s.focus.spot
    setFlash(spot)
    const el = root.current!,
      r = img.current!.getBoundingClientRect()
    el.scrollTo({
      left: (spot.rect.x + spot.rect.width / 2) * r.width - el.clientWidth / 2,
      top: (spot.rect.y + spot.rect.height / 2) * r.height - el.clientHeight / 2,
      behavior: scrollBehavior(),
    })
    const timer = setTimeout(() => setFlash(undefined), 1700)
    return () => {
      clearTimeout(timer)
      setFlash(undefined)
    }
  }, [s.focus, fit])
  useLayoutEffect(() => {
    start.current = null
    setDrag(undefined)
    if (s.keys && !s.selection) root.current!.focus()
  }, [s.mark, s.keys, !s.selection])
  function scale(delta: number) {
    if (!root.current || !ratio) return
    const node = root.current
    const next = Math.max(Math.min(0.1, fit), Math.min(12, ratio * delta))
    const width = img.current!.naturalWidth,
      height = img.current!.naturalHeight
    const x = (node.scrollLeft + node.clientWidth / 2) / Math.max(node.clientWidth, width * ratio)
    const y = (node.scrollTop + node.clientHeight / 2) / Math.max(node.clientHeight, height * ratio)
    setZoom(next)
    requestAnimationFrame(() =>
      node.scrollTo(x * width * next - node.clientWidth / 2, y * height * next - node.clientHeight / 2),
    )
  }
  function spot(e: PointerEvent): Visual {
    const r = img.current!.getBoundingClientRect()
    const x = Math.min(r.right, Math.max(r.x, e.clientX)),
      y = Math.min(r.bottom, Math.max(r.y, e.clientY))
    const dx = x - start.current!.x,
      dy = y - start.current!.y
    const box = Math.abs(dx) >= 5 && Math.abs(dy) >= 5
    const rect = {
      x: (Math.min(x, start.current!.x) - r.x) / r.width,
      y: (Math.min(y, start.current!.y) - r.y) / r.height,
      width: box ? Math.abs(dx) / r.width : 0,
      height: box ? Math.abs(dy) / r.height : 0,
    }
    return {
      type: box ? 'region' : 'point',
      rect,
    }
  }
  function finish(e: PointerEvent) {
    if (!start.current) return
    const selected = spot(e)
    start.current = null
    setDrag(undefined)
    if (!s.mark) return
    let png: string | undefined
    const imgRect = img.current!.getBoundingClientRect()
    const r = selected.rect
    if (selected.type === 'region') {
      const image = img.current!
      const w = image.naturalWidth,
        h = image.naturalHeight
      try {
        png = cropImage(
          image,
          new DOMRect(r.x * w, r.y * h, r.width * w, r.height * h),
          svg ? Math.max(1, (imgRect.width / w) * devicePixelRatio) : 1,
        )
      } catch {
        /* The normalized position still identifies the region. */
      }
    }
    s.onPick({
      kind: 'note',
      positions: [selected],
      png,
      x: e.clientX,
      y: e.clientY,
      box: new DOMRect(
        imgRect.x + r.x * imgRect.width,
        imgRect.y + r.y * imgRect.height,
        r.width * imgRect.width,
        r.height * imgRect.height,
      ),
    })
  }
  const selected = drag ?? s.selection?.positions[0] ?? flash
  return (
    <section
      className="picture"
      ref={root}
      aria-label={s.file}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region needs keyboard focus
      tabIndex={0}
      data-mark={s.mark || undefined}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || e.target !== e.currentTarget || !s.mark) return
        e.preventDefault()
        const { left, top, width, height } = e.currentTarget.getBoundingClientRect()
        s.onPick({ kind: 'note', positions: [], x: left + width / 2, y: top + height / 2 })
      }}
    >
      {error && <p role="alert">图片加载失败</p>}
      <div
        className="image-bounds"
        style={
          ratio && graphic
            ? { width: graphic.naturalWidth * ratio, height: graphic.naturalHeight * ratio }
            : undefined
        }
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary || !fit || (e.target as Element).closest('button')) return
          const el = root.current!
          e.preventDefault()
          start.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (!start.current) return
          const p = start.current
          if (!s.mark) root.current!.scrollTo(p.left + p.x - e.clientX, p.top + p.y - e.clientY)
          else setDrag(spot(e))
        }}
        onPointerUp={finish}
        onPointerCancel={() => {
          setDrag(undefined)
          start.current = null
        }}
      >
        <img ref={img} src={src} alt={s.file} draggable={false} onLoad={resize} onError={() => setError(true)} />
        {visual(selected) && <div className={`image-ink ${selected.type}`} style={style(selected)} />}
        {s.pins.map((n) => {
          const p = n.positions[0]
          return (
            visual(p) && (
              <Button
                key={n.id}
                className="pin"
                aria-label={`标注 ${n.number}`}
                style={{ left: style(p).left, top: style(p).top }}
                onClick={() => s.onFocus(n)}
              >
                {n.number}
              </Button>
            )
          )
        })}
      </div>
      <div className="zoom">
        <Tool label="缩小" onClick={() => scale(0.8)}>
          <Minus />
        </Tool>
        <Tool label="原始尺寸" aria-label={`原始尺寸 ${Math.round(ratio * 100)}%`} onClick={() => setZoom(1)}>
          {Math.round(ratio * 100)}%
        </Tool>
        <Tool label="放大" onClick={() => scale(1.25)}>
          <Plus />
        </Tool>
        <Tool label="适应视口" onClick={() => setZoom(undefined)}>
          <Scaling />
        </Tool>
      </div>
    </section>
  )
}
