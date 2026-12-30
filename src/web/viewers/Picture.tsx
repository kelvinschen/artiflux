import { Minus, Plus, Scaling } from 'lucide-react'
import {
  type CSSProperties,
  type PointerEvent,
  type RefObject,
  type SyntheticEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import type { Position } from '../../core/model.ts'
import { cropImage, pixels, type Still } from '../capture.ts'
import { type Pick, type Surface, scrollBehavior } from '../review.ts'
import { Button, Tool } from '../ui/index.tsx'

type Visual = Extract<Position, { type: 'point' | 'region' }>
function visual(spot?: Position): spot is Visual {
  return spot?.type === 'region' || spot?.type === 'point'
}
function style({ rect: r }: Visual): CSSProperties {
  return { left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.width * 100}%`, height: `${r.height * 100}%` }
}

function pickOn(image: Still, spot: Visual, x: number, y: number, ratio = 1): Pick {
  const { rect: r, type } = spot
  const { width: w, height: h } = pixels(image)
  const video = image instanceof HTMLVideoElement
  const on = image.getBoundingClientRect()
  let png: string | undefined
  // A point in a video keeps its whole frame, which nobody could find again from the numbers alone.
  if (video || type === 'region') {
    const box =
      type === 'region' ? new DOMRect(r.x * w, r.y * h, r.width * w, r.height * h) : new DOMRect(0, 0, w, h)
    try {
      png = cropImage(image, box, ratio)
    } catch {
      /* The normalized position still identifies the region. */
    }
  }
  return {
    kind: 'note',
    positions: [video ? { ...spot, time: image.currentTime } : spot],
    png,
    x,
    y,
    box: new DOMRect(on.x + r.x * on.width, on.y + r.y * on.height, r.width * on.width, r.height * on.height),
  }
}

/** The frame on screen, as a whole. */
export function wholeFrame(video: HTMLVideoElement) {
  const { x, y, width, height } = video.getBoundingClientRect()
  const rect = { x: 0, y: 0, width: 1, height: 1 }
  return pickOn(video, { type: 'region', rect }, x + width / 2, y + height / 2)
}

export function toggle(media: HTMLMediaElement) {
  // A file that cannot play reports it through its error event.
  if (media.paused) media.play().catch(() => {})
  else media.pause()
}

interface Props {
  surface: Surface
  src: string
  /** Show a video instead of a still picture. */
  video?: RefObject<HTMLVideoElement | null>
}

export function Picture({ surface: s, src, video }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const still = useRef<HTMLImageElement>(null)
  const img: RefObject<Still | null> = video ?? still
  const [zoom, setZoom] = useState<number>()
  const [fit, setFit] = useState(0)
  const [error, setError] = useState(false)
  const [drag, setDrag] = useState<Visual>()
  const [flash, setFlash] = useState<Visual>()
  const start = useRef<{ x: number; y: number; left: number; top: number } | null>(null)
  const ratio = zoom ?? fit
  const size = img.current && pixels(img.current)
  const svg = /\.svg$/i.test(s.file)
  function resize() {
    if (!root.current || !img.current) return
    const { width, height } = pixels(img.current)
    if (!width) return
    const { clientWidth: w, clientHeight: h } = root.current
    setFit(Math.min((w - 32) / width, (h - 40) / height, svg ? 4 : 1))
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
    if (s.keys && !s.selection && !video) root.current!.focus()
  }, [s.mark, s.keys, !s.selection])
  function scale(delta: number) {
    if (!root.current || !ratio) return
    const node = root.current
    const next = Math.max(Math.min(0.1, fit), Math.min(12, ratio * delta))
    const { width, height } = pixels(img.current!)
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
    const moved = Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y)
    start.current = null
    setDrag(undefined)
    if (!s.mark) {
      if (video && moved < 5) toggle(video.current!)
      return
    }
    const image = img.current!
    const shown = image.getBoundingClientRect().width / pixels(image).width
    s.onPick(pickOn(image, selected, e.clientX, e.clientY, svg ? Math.max(1, shown * devicePixelRatio) : 1))
  }
  const loading = {
    src,
    draggable: false,
    onError: (_: SyntheticEvent) => setError(true),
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
        if (video) return s.onPick(wholeFrame(video.current!))
        const { left, top, width, height } = e.currentTarget.getBoundingClientRect()
        s.onPick({ kind: 'note', positions: [], x: left + width / 2, y: top + height / 2 })
      }}
    >
      {error && <p role="alert">{video ? '无法播放此视频' : '图片加载失败'}</p>}
      <div
        className="image-bounds"
        style={ratio && size ? { width: size.width * ratio, height: size.height * ratio } : undefined}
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
        {video ? (
          <video {...loading} ref={video} preload="auto" playsInline onLoadedMetadata={resize} />
        ) : (
          <img {...loading} ref={still} alt={s.file} onLoad={resize} />
        )}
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
