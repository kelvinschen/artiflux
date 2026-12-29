import { dequal } from 'dequal/lite'
import type { Position } from '../core/model.ts'
import { capture } from './capture.ts'

/** Injected in the served HTML response only. Runs in a sandboxed, opaque origin. */
let enabled = false
let pinned = false
let ink: string
let context: Record<string, unknown> | undefined
let highlight: HTMLDivElement | undefined
let pending: ((saved: boolean) => void) | undefined

function send(type: string, data: object = {}) {
  parent.postMessage({ ...data, type: `artiflux:${type}` }, '*')
}

function pointAt(box?: DOMRect) {
  if (!box) {
    highlight?.remove()
    return
  }
  const { x, y, width, height } = box
  highlight ??= document.createElement('div')
  highlight.dataset.artifluxOverlay = ''
  highlight.setAttribute('aria-hidden', 'true')
  highlight.style.cssText = `position:fixed;pointer-events:none;z-index:2147483647;left:${x}px;top:${y}px;
   width:${width}px;height:${height}px;outline:2px solid ${ink};background:color-mix(in srgb,${ink} 9%,transparent);border-radius:4px;`
  if (!highlight.isConnected) document.documentElement.append(highlight)
}

function selectorFor(node: Element): string {
  const parts: string[] = []
  for (let e: Element | null = node; e; e = e.parentElement) {
    if (e.id && document.querySelectorAll(`#${CSS.escape(e.id)}`).length === 1) {
      parts.unshift(`#${CSS.escape(e.id)}`)
      break
    }
    for (const attr of ['data-testid', 'data-block', 'data-widget', 'data-section', 'aria-label']) {
      const value = e.getAttribute(attr)
      if (!value || value.length > 128) continue
      const selector = `[${attr}="${CSS.escape(value)}"]`
      if (document.querySelectorAll(selector).length === 1) return [selector, ...parts].join(' > ')
    }
    const index = e.parentElement ? Array.from(e.parentElement.children).indexOf(e) + 1 : 1
    parts.unshift(`${e.localName}:nth-child(${index})`)
  }
  return parts.join(' > ')
}

function quoteOf(el: Element) {
  return (el.textContent?.replace(/\s+/g, ' ').trim() || el.getAttribute('alt') || el.localName).slice(0, 256)
}

function find(spot: Position) {
  if (!('selector' in spot) || !spot.selector) return
  try {
    const el = document.querySelector(spot.selector)
    if (el && quoteOf(el) === spot.quote) return el
  } catch {}
  return undefined
}

function region(el: Element, spot: Position) {
  const box = el.getBoundingClientRect()
  if (spot.type !== 'region') return box
  const r = spot.rect
  return new DOMRect(
    box.left + r.x * box.width,
    box.top + r.y * box.height,
    r.width * box.width,
    r.height * box.height,
  )
}

type Pin = { spot?: Position; number: number; id: string }
let pins: Pin[] = []
let visiblePins: Pin[] = []
function matchPins() {
  visiblePins = pins.filter(({ spot }) => spot && 'selector' in spot && dequal(spot.context, context))
  schedule()
}
let selected: Position | undefined
let drag: { x: number; y: number; el: Element } | undefined
let epoch = 0
let frame = 0
function draw() {
  frame = 0
  if (selected) {
    const el = find(selected)
    pointAt(el ? region(el, selected) : undefined)
  } else if (!pinned && !drag) pointAt()
  for (const marker of document.querySelectorAll('[data-artiflux-pin]')) marker.remove()
  for (const pin of visiblePins) {
    if (!pin.spot) continue
    const el = find(pin.spot)
    if (!el) continue
    const { left, top } = region(el, pin.spot)
    if (top < -20 || top > innerHeight) continue
    const button = document.createElement('button')
    button.setAttribute('aria-label', `标注 ${pin.number}`)
    button.dataset.artifluxOverlay = ''
    button.dataset.artifluxPin = pin.id
    button.textContent = String(pin.number)
    button.style.cssText = `all:initial;box-sizing:border-box;cursor:pointer;position:fixed;display:grid;place-items:center;top:${Math.max(2, top - 8)}px;left:${Math.max(2, left - 17)}px;z-index:2147483647;background:${ink};border-radius:99px;color:white;font:600 11px system-ui;width:21px;height:21px;box-shadow:0 0 0 2px white,0 2px 6px #0003`
    button.onclick = () => send('pin', { id: pin.id })
    document.documentElement.append(button)
  }
}
function schedule() {
  if (!frame) frame = requestAnimationFrame(draw)
}

window.addEventListener('message', (event) => {
  if (event.source !== parent || !event.data) return
  const data = event.data
  if (data.type === 'artiflux:mode') {
    ink = data.ink
    enabled = Boolean(data.enabled)
    epoch++
    pinned = false
    selected = undefined
    drag = undefined
    pointAt()
  } else if (data.type === 'artiflux:focus') {
    const el = dequal(data.context, context) && find(data)
    if (!el) return send('miss')
    const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
    if (data.rect) {
      const r = region(el, { ...data, type: 'region' })
      window.scrollBy({ top: r.y + r.height / 2 - innerHeight / 2, behavior })
    } else el.scrollIntoView({ block: 'center', behavior })
    selected = { ...data, type: data.rect ? 'region' : 'element' }
    const attempt = ++epoch
    schedule()
    setTimeout(() => {
      if (epoch === attempt) {
        selected = undefined
        pointAt()
      }
    }, 1650)
  } else if (data.type === 'artiflux:pins') {
    pins = data.pins
    ink = data.ink
    matchPins()
  } else if (data.type === 'artiflux:answer') {
    pending?.(data.saved === true)
    pending = undefined
  }
})
function target(e: MouseEvent) {
  return enabled && !pinned && e.target instanceof Element && !e.target.closest('[data-artiflux-pin]')
    ? e.target
    : undefined
}
function rect(e: PointerEvent) {
  const x = Math.max(0, Math.min(innerWidth, e.clientX)),
    y = Math.max(0, Math.min(innerHeight, e.clientY))
  return new DOMRect(Math.min(drag!.x, x), Math.min(drag!.y, y), Math.abs(x - drag!.x), Math.abs(y - drag!.y))
}
window.addEventListener(
  'pointerdown',
  (e) => {
    const el = target(e)
    if (!el || e.button !== 0) return
    e.preventDefault()
    e.stopImmediatePropagation()
    drag = { x: e.clientX, y: e.clientY, el }
    el.setPointerCapture(e.pointerId)
  },
  true,
)
window.addEventListener(
  'pointermove',
  (e) => {
    const el = target(e)
    if (!el) return
    const box = drag && rect(e)
    pointAt(box && box.width > 4 && box.height > 4 ? box : el.getBoundingClientRect())
  },
  true,
)
window.addEventListener('pointercancel', () => {
  drag = undefined
  pointAt()
})
window.addEventListener('pointerout', (e) => {
  if (!pinned && !drag && !e.relatedTarget) pointAt()
})
window.addEventListener(
  'pointerup',
  async (e) => {
    if (!enabled || !drag || pinned) return
    e.preventDefault()
    e.stopImmediatePropagation()
    let el = drag.el
    const box = rect(e)
    drag = undefined
    const crop = box.width >= 5 && box.height >= 5
    if (crop)
      while (el.parentElement) {
        const b = el.getBoundingClientRect()
        if (b.x <= box.x && b.y <= box.y && b.right >= box.right && b.bottom >= box.bottom) break
        el = el.parentElement
      }
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height) return
    const area = crop ? box : r
    const clip = (v: number) => Math.min(1, Math.max(0, v))
    const spot: Position = crop
      ? {
          type: 'region',
          selector: selectorFor(el),
          quote: quoteOf(el),
          context,
          rect: {
            x: clip((box.x - r.x) / r.width),
            y: clip((box.y - r.y) / r.height),
            width: clip(box.width / r.width),
            height: clip(box.height / r.height),
          },
          viewport: { width: innerWidth, height: innerHeight, scroll_x: scrollX, scroll_y: scrollY },
        }
      : { type: 'element', selector: selectorFor(el), quote: quoteOf(el), context }
    selected = spot
    pinned = true
    pointAt(area)
    const attempt = ++epoch
    const png = crop ? await capture(box).catch(() => undefined) : undefined
    if (attempt === epoch)
      send('pick', {
        ...spot,
        x: e.clientX,
        y: e.clientY,
        box: area.toJSON(),
        png,
      })
  },
  true,
)
window.addEventListener(
  'click',
  (e) => {
    if (enabled && !(e.target instanceof Element && e.target.closest('[data-artiflux-pin]'))) {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
  },
  true,
)
window.addEventListener('scroll', schedule, true)
window.addEventListener('resize', schedule)
window.addEventListener(
  'keydown',
  (e) => {
    if (enabled && e.key === 'Escape') {
      epoch++
      send('cancel')
    }
  },
  true,
)

if (
  parent !== window &&
  !new URLSearchParams(location.search).has('readonly') &&
  !location.pathname.startsWith('/content/draft-')
) {
  Object.assign(window, {
    artiflux: {
      setContext(value: Record<string, unknown> | null) {
        const next = value == null ? undefined : JSON.parse(JSON.stringify(value))
        if (dequal(context, next)) return
        context = next
        selected = undefined
        pointAt()
        matchPins()
      },
      async submit(key: string, payload: unknown) {
        if (pending || typeof key !== 'string' || !key.trim() || key.length > 128) return false
        try {
          send('submit', { key, payload: JSON.parse(JSON.stringify(payload)) })
        } catch {
          return false
        }
        return new Promise<boolean>((resolve) => {
          pending = resolve
        })
      },
    },
  })
}
