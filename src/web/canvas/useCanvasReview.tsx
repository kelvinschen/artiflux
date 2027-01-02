import { type PointerEvent, type RefObject, useLayoutEffect, useRef, useState } from 'react'
import type { Canvas } from '../../core/canvas.ts'
import { intersects, type Point, type Rect } from '../../core/geometry.ts'
import type { NodeRef } from '../../core/inputs.ts'
import type { Position } from '../../core/model.ts'
import { Pin } from '../annotation/Pin.tsx'
import type { Surface } from '../annotation/surface.ts'
import { useFlash } from '../annotation/useFlash.ts'
import { capture } from '../capture.ts'
import type { CanvasGesture } from '../messages.ts'

type Place = Extract<Position, { type: 'canvas_region' | 'canvas_point' }>

function location(p: Place) {
  return p.type === 'canvas_region' ? p.rect : p
}
function isPlace(p?: Position): p is Place {
  return p?.type === 'canvas_point' || p?.type === 'canvas_region'
}

/** A frame can only report the drag. The host knows what else is under the entire rectangle. */
export function useCanvasReview(
  s: Surface,
  canvas: Canvas,
  view: RefObject<HTMLElement | null>,
  world: RefObject<HTMLElement | null>,
  pages: Map<string, NodeRef['page']>,
) {
  const drag = useRef<(Point & { native?: string; node?: string }) | undefined>(undefined)
  const cancelled = useRef(false)
  const [rubber, setRubber] = useState<DOMRect>()
  const [flash, show] = useFlash<Place>()
  const epoch = useRef(0)
  function cancel() {
    if (drag.current) cancelled.current = true
    drag.current = undefined
    setRubber(undefined)
  }
  useLayoutEffect(() => {
    cancel()
    function cancelOnEscape(e: KeyboardEvent) {
      if (e.key === 'Escape' && drag.current) {
        e.preventDefault()
        cancel()
      }
    }
    window.addEventListener('keydown', cancelOnEscape, true)
    return () => {
      window.removeEventListener('keydown', cancelOnEscape, true)
      epoch.current++
    }
  }, [s.mark, s.selection])
  useLayoutEffect(() => {
    if (isPlace(s.focus?.spot)) return show(s.focus.spot)
    return undefined
  }, [s.focus])
  function toWorld(box: DOMRect): Rect {
    const r = world.current!.getBoundingClientRect()
    const unit = (value: number) => Math.round((value / r.width) * 100) / 100
    return { x: unit(box.x - r.x), y: unit(box.y - r.y), width: unit(box.width), height: unit(box.height) }
  }
  function local(box: DOMRect, id?: string) {
    if (!id) return false
    const rect = toWorld(box)
    const hit = canvas.nodes.findLast((n) => n.type !== 'group' && intersects(n, rect))
    return (
      hit?.id === id &&
      rect.x >= hit.x &&
      rect.y >= hit.y &&
      rect.x + rect.width <= hit.x + hit.width &&
      rect.y + rect.height <= hit.y + hit.height
    )
  }
  async function region(box: DOMRect) {
    const attempt = ++epoch.current
    const rect = toWorld(box)
    const nodes = canvas.nodes.flatMap((n) =>
      pages.get(n.id) && intersects(n, rect) ? [{ id: n.id, page: pages.get(n.id) }] : [],
    )
    setRubber(box)
    const png = await capture({ rect: box }, view.current!).catch(() => undefined)
    if (attempt !== epoch.current) return
    setRubber(undefined)
    s.onPick({ x: box.right, y: box.bottom, box, png, positions: [{ type: 'canvas_region', rect, nodes }] })
  }
  function gesture(frame: HTMLIFrameElement, g: Extract<CanvasGesture, { kind: 'box' }>, port?: MessagePort) {
    if (!s.mark || s.selection || ![g.x, g.y, g.width, g.height].every(Number.isFinite)) return
    const b = frame.getBoundingClientRect()
    const scale = b.width / frame.clientWidth
    const box = new DOMRect(b.x + g.x * scale, b.y + g.y * scale, g.width * scale, g.height * scale)
    const crop = g.width >= 5 && g.height >= 5
    if (!g.done) return setRubber(crop ? box : undefined)
    setRubber(undefined)
    const inside = !crop || local(box, frame.closest<HTMLElement>('[data-node]')?.dataset.node)
    port?.postMessage(inside)
    port?.close()
    if (!inside) void region(box)
  }
  function down(e: PointerEvent<HTMLElement>) {
    if (!e.isPrimary) return
    cancelled.current = false
    const el = e.target as Element
    if (
      !s.mark ||
      s.selection ||
      e.currentTarget.hasAttribute('data-grab') ||
      e.button !== 0 ||
      el.closest('.pin,.timeline,.data-tools,.outline,.sound,.blocked')
    )
      return
    // Escape follows the document that owns the drag, even after crossing an iframe.
    e.currentTarget.focus({ preventScroll: true })
    const node = el.closest<HTMLElement>('[data-node]')?.dataset.node
    const native = el.closest('.image-bounds,.reader') ? node : undefined
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      node,
      native,
    }
    if (!native) {
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
    }
  }
  function update(e: PointerEvent<HTMLElement>, done: boolean) {
    if (!e.isPrimary) return
    if (cancelled.current && done) e.preventDefault()
    const from = drag.current
    if (!from) return
    const x = e.clientX,
      y = e.clientY
    const box = new DOMRect(Math.min(x, from.x), Math.min(y, from.y), Math.abs(x - from.x), Math.abs(y - from.y))
    const crop = box.width >= 5 && box.height >= 5
    const cross = crop && !local(box, from.native)
    setRubber(!done && cross ? box : undefined)
    if (!done) return
    drag.current = undefined
    if (!cross && from.native) return
    e.preventDefault()
    if (cross) {
      getSelection()?.removeAllRanges()
      void region(box)
    } else {
      const point = toWorld(new DOMRect(x, y))
      s.onPick({
        x,
        y,
        positions: [
          {
            type: 'canvas_point',
            x: point.x,
            y: point.y,
            node: from.node ? { id: from.node, page: pages.get(from.node) } : undefined,
          },
        ],
      })
    }
  }
  const selected = s.selection?.positions[0] ?? flash
  const area = rubber ? toWorld(rubber) : isPlace(selected) ? location(selected) : undefined
  const ink = (
    <div className="canvas-ink" data-artiflux-overlay="">
      {area && (
        <div
          className={`canvas-selection${'width' in area ? '' : ' point'}`}
          style={{
            left: area.x,
            top: area.y,
            ...('width' in area ? { width: area.width, height: area.height } : {}),
          }}
        />
      )}
      {s.pins.map((note) => {
        const p = note.positions[0]
        if (!isPlace(p)) return null
        const at = location(p)
        return <Pin key={note.id} note={note} onClick={() => s.onFocus(note)} style={{ left: at.x, top: at.y }} />
      })}
    </div>
  )
  return {
    cancel,
    gesture,
    ink,
    events: {
      onPointerDownCapture: down,
      onPointerMoveCapture: (e: PointerEvent<HTMLElement>) => update(e, false),
      onPointerUpCapture: (e: PointerEvent<HTMLElement>) => update(e, true),
      onPointerCancelCapture: cancel,
      onClickCapture: (e: React.MouseEvent<HTMLElement>) => {
        if (s.mark && (e.target as Element).closest('[data-kind="file"] > button')) {
          e.preventDefault()
          e.stopPropagation()
        }
      },
    },
  }
}
