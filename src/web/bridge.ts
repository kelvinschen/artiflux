import { markShortcut } from './annotation/surface.ts'
import { exitFocusShortcut, gestures } from './canvas/gestures.ts'
import { capture, elementShot } from './capture.ts'
import type { HostMessage, HostMessages, HtmlAnchor, PageMessages } from './messages.ts'

/** Injected in the served HTML response only. Runs in a sandboxed, opaque origin. */
let enabled = false
let canvas: HostMessages['mode']['canvas']
let releaseGestures: (() => void) | undefined
let pinned = false
let ink: string
let radius: string
let context: Record<string, unknown> | undefined
let highlight: HTMLDivElement | undefined
const crosshair = document.createElement('style')
crosshair.dataset.artifluxOverlay = ''
crosshair.textContent = 'html,body,body *{cursor:crosshair!important;touch-action:none!important}'
const delivery = `${location.origin}${location.pathname.split('/').slice(0, 3).join('/')}/`

function send<Type extends keyof PageMessages>(type: Type, data: PageMessages[Type], ...ports: MessagePort[]) {
  parent.postMessage({ ...data, type: `artiflux:${type}` }, '*', ports)
}

// An opaque frame cannot use the host's Storage. The first script needs a synchronous snapshot.
const initial = window.name.startsWith('artiflux:') ? window.name.slice(9) : '[]'
window.name = ''
const shared = new Map<string, string>(JSON.parse(initial))
function apply(values: Map<string, string>, key: string | null, value: string | null) {
  if (key === null) values.clear()
  else if (value === null) values.delete(key)
  else values.set(key, value)
}
for (const name of ['localStorage', 'sessionStorage']) {
  const local = name === 'localStorage'
  const values = local ? shared : new Map<string, string>()
  function update(key: string | null, value: string | null) {
    if (key === null ? !values.size : (values.get(key) ?? null) === value) return
    apply(values, key, value)
    if (local) send('storage', { key, value })
  }
  const storage = {
    getItem: (key: string) => values.get(String(key)) ?? null,
    setItem: (key: string, value: unknown) => update(String(key), String(value)),
    removeItem: (key: string) => update(String(key), null),
    clear: () => update(null, null),
    key: (index: number) => Array.from(values.keys())[index] ?? null,
    get length() {
      return values.size
    },
  }
  const store = new Proxy(Object.create(storage), {
    get: (object, key) => (key in object ? object[key] : values.get(String(key))),
    set(_, key, value) {
      storage.setItem(String(key), value)
      return true
    },
    deleteProperty(_, key) {
      storage.removeItem(String(key))
      return true
    },
    ownKeys: () => [...values.keys()],
    getOwnPropertyDescriptor(_, key) {
      if (values.has(String(key)))
        return { configurable: true, enumerable: true, writable: true, value: values.get(String(key)) }
      return undefined
    },
  })
  Object.defineProperty(window, name, { value: store })
}

// The reviewer cannot see the console, so say what the page is missing.
document.addEventListener('securitypolicyviolation', (e) => send('blocked', { url: e.blockedURI }))
window.addEventListener(
  'error',
  (e) => {
    const el = e.target
    if (el instanceof HTMLLinkElement) send('blocked', { url: el.href })
    else if (el instanceof HTMLScriptElement || el instanceof HTMLImageElement || el instanceof HTMLMediaElement)
      send('blocked', { url: el.src })
  },
  true,
)
// Links can move this frame to another page of the delivery. Notes must name the page on screen.
let reported = location.href
send('page', { url: reported })
function reportRoute() {
  if (!canvas || location.href === reported || location.pathname !== new URL(reported).pathname) return
  reported = location.href
  send('page', { url: reported })
}
window.addEventListener('hashchange', reportRoute)
window.addEventListener('popstate', reportRoute)
window.addEventListener('scroll', () => send('scroll', { top: window.scrollY, left: window.scrollX }))
window.addEventListener('click', (e) => {
  const link = e.target instanceof Element && e.target.closest<HTMLAnchorElement>('a[href]')
  if (!link || enabled || e.defaultPrevented || !/^(https?|mailto):/.test(link.protocol)) return
  if (!link.href.startsWith(delivery)) {
    e.preventDefault()
    send('blocked', { url: link.href })
  } else if (link.pathname !== location.pathname && !link.hasAttribute('download')) {
    e.preventDefault()
    send('link', { url: link.href })
  } else if (link.target && link.target !== '_self') {
    e.preventDefault()
    location.href = link.href
  }
})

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
   width:${width}px;height:${height}px;outline:2px solid ${ink};background:color-mix(in srgb,${ink} 9%,transparent);border-radius:${radius};`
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
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, (node) =>
    node.parentElement?.closest('script,style,template,[data-artiflux-overlay]')
      ? NodeFilter.FILTER_REJECT
      : NodeFilter.FILTER_ACCEPT,
  )
  let text = ''
  while (text.length <= 256 && walker.nextNode())
    text = (text + walker.currentNode.nodeValue).replace(/\s+/g, ' ').trimStart()
  return (text.trim() || el.getAttribute('alt') || el.localName).slice(0, 256)
}

function find(spot: HtmlAnchor) {
  try {
    const el = document.querySelector(spot.selector)
    // A region is placed by its container's box, whose text may include a clock or a counter.
    if (el && (spot.type === 'region' || quoteOf(el) === spot.quote)) return el
  } catch {}
  return undefined
}

function region(el: Element, spot: HtmlAnchor) {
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

let pins: HostMessages['pins']['pins'] = []
let selected: HtmlAnchor | undefined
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
  for (const pin of pins) {
    const el = find(pin.spot)
    if (!el) continue
    const { left, top } = region(el, pin.spot)
    if (top < -20 || top > innerHeight) continue
    const button = document.createElement('button')
    button.setAttribute('aria-label', `标注 ${pin.id}`)
    button.dataset.artifluxOverlay = ''
    button.dataset.artifluxPin = pin.id
    button.textContent = pin.id
    button.style.cssText = `all:initial;box-sizing:border-box;cursor:pointer;position:fixed;display:grid;place-items:center;top:${Math.max(2, top - 8)}px;left:${Math.max(2, left - 17)}px;z-index:2147483647;background:${ink};border-radius:50%;color:white;font:600 11px system-ui;width:24px;height:24px;box-shadow:0 0 0 2px white,0 2px 6px #0003`
    button.onclick = () => send('pin', { id: pin.id })
    document.documentElement.append(button)
  }
}
function schedule() {
  if (!frame) frame = requestAnimationFrame(draw)
}

window.addEventListener('message', (event) => {
  if (event.source !== parent || !event.data) return
  const data = event.data as HostMessage
  if (data.type === 'artiflux:storage') {
    const oldValue = data.key === null ? null : (shared.get(data.key) ?? null)
    apply(shared, data.key, data.value)
    window.dispatchEvent(new StorageEvent('storage', { key: data.key, oldValue, newValue: data.value }))
  } else if (data.type === 'artiflux:scroll') window.scrollTo(data)
  else if (data.type === 'artiflux:mode') {
    if (data.canvas !== canvas) {
      releaseGestures?.()
      canvas = data.canvas
      releaseGestures =
        canvas === 'overview'
          ? gestures(document.documentElement, (gesture) => send('gesture', { gesture }), cancelDrag)
          : undefined
    }
    ink = data.ink
    radius = data.radius
    enabled = Boolean(data.enabled)
    if (enabled) {
      reportRoute()
      document.head.append(crosshair)
    } else crosshair.remove()
    if (!enabled) {
      cursor = undefined
      lent?.removeAttribute('tabindex')
      lent = undefined
    }
    epoch++
    pinned = false
    selected = undefined
    drag = undefined
    pointAt()
    if (data.keys) step(0)
  } else if (data.type === 'artiflux:capture' && canvas && event.ports[0]) {
    const port = event.ports[0]
    void capture({ rect: DOMRect.fromRect(data.rect) })
      .catch(() => undefined)
      .then((png) => {
        port.postMessage(png)
        port.close()
      })
  } else if (data.type === 'artiflux:focus') {
    focus(data.spot, ++epoch, performance.now() + 2000)
  } else if (data.type === 'artiflux:pins') {
    pins = data.pins
    ink = data.ink
    schedule()
  }
})
// The page may still be rendering when the reviewer returns to a note.
function focus(data: HtmlAnchor, attempt: number, deadline: number) {
  if (epoch !== attempt) return
  const el = find(data)
  if (!el) {
    if (performance.now() > deadline) send('miss', {})
    else setTimeout(() => focus(data, attempt, deadline), 100)
    return
  }
  const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
  if (data.type === 'region') {
    const r = region(el, data)
    window.scrollBy({ top: r.y + r.height / 2 - innerHeight / 2, behavior })
  } else el.scrollIntoView({ block: 'center', behavior })
  selected = data
  schedule()
  setTimeout(() => {
    if (epoch === attempt) {
      selected = undefined
      pointAt()
    }
  }, 1650)
}
function target(e: MouseEvent) {
  return enabled && !pinned && e.target instanceof Element && !e.target.closest('[data-artiflux-pin]')
    ? e.target
    : undefined
}
// The page forgets its focused element while the reviewer writes the note.
let cursor: HTMLElement | SVGElement | undefined
let lent: HTMLElement | SVGElement | undefined
/** Move the keyboard through everything visible on the page, whether or not it takes focus by itself. */
function step(by: number) {
  const items = [...document.body.querySelectorAll<HTMLElement | SVGElement>('*')].filter(
    (el) =>
      !el.closest('[data-artiflux-overlay]') &&
      el.checkVisibility() &&
      (el.matches('img,svg,canvas,video,input,select,textarea') ||
        (!el.closest('svg') && [...el.childNodes].some((n) => n instanceof Text && n.data.trim()))),
  )
  const active = document.activeElement as HTMLElement
  const at = items.indexOf(active === document.body && cursor ? cursor : active)
  const next =
    at < 0
      ? items.find((el) => el.getBoundingClientRect().bottom > 0)
      : items[Math.max(0, Math.min(items.length - 1, at + by))]
  if (!next) return
  cursor = next
  lent?.removeAttribute('tabindex')
  lent = next.tabIndex < 0 && !next.hasAttribute('tabindex') ? next : undefined
  if (lent) lent.tabIndex = -1
  next.focus({ preventScroll: true })
  next.scrollIntoView({ block: 'nearest' })
  pointAt(next.getBoundingClientRect())
}
function rect(e: PointerEvent) {
  const x = canvas === 'overview' ? e.clientX : Math.max(0, Math.min(innerWidth, e.clientX)),
    y = canvas === 'overview' ? e.clientY : Math.max(0, Math.min(innerHeight, e.clientY))
  return new DOMRect(Math.min(drag!.x, x), Math.min(drag!.y, y), Math.abs(x - drag!.x), Math.abs(y - drag!.y))
}
window.addEventListener(
  'pointerdown',
  (e) => {
    const el = target(e)
    if (!el || e.button !== 0 || !e.isPrimary) return
    e.preventDefault()
    e.stopImmediatePropagation()
    if (canvas) window.focus()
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
    if (canvas === 'overview' && box) {
      pointAt()
      send('gesture', { gesture: { kind: 'box', ...box.toJSON(), done: false } })
      return
    }
    pointAt(box && box.width > 4 && box.height > 4 ? box : el.getBoundingClientRect())
  },
  true,
)
function cancelDrag() {
  if (canvas === 'overview' && drag)
    send('gesture', { gesture: { kind: 'box', x: 0, y: 0, width: 0, height: 0, done: true } })
  drag = undefined
  pointAt()
}
window.addEventListener('pointercancel', cancelDrag)
window.addEventListener('pointerout', (e) => {
  if (!pinned && !drag && !e.relatedTarget) pointAt()
})
window.addEventListener(
  'pointerup',
  (e) => {
    if (!enabled || !drag || pinned || !e.isPrimary || e.button !== 0) return
    e.preventDefault()
    e.stopImmediatePropagation()
    const { el } = drag
    const box = rect(e)
    drag = undefined
    if (canvas === 'overview' && box.width >= 5 && box.height >= 5) {
      const { port1, port2 } = new MessageChannel()
      const attempt = epoch
      port1.onmessage = ({ data }) => {
        port1.close()
        if (data && epoch === attempt) void choose(el, e.clientX, e.clientY, box)
      }
      send('gesture', { gesture: { kind: 'box', ...box.toJSON(), done: true } }, port2)
    } else void choose(el, e.clientX, e.clientY, box)
  },
  true,
)
async function choose(el: Element, x: number, y: number, box = new DOMRect()) {
  const crop = box.width >= 5 && box.height >= 5
  let r = el.getBoundingClientRect()
  while (crop && el.parentElement) {
    if (r.left <= box.left && r.top <= box.top && r.right >= box.right && r.bottom >= box.bottom) break
    el = el.parentElement
    r = el.getBoundingClientRect()
  }
  if (!r.width || !r.height) return
  const area = crop ? box : r
  const clip = (v: number) => Math.min(1, Math.max(0, v))
  const spot = crop
    ? {
        type: 'region' as const,
        selector: selectorFor(el),
        rect: {
          x: clip((box.x - r.x) / r.width),
          y: clip((box.y - r.y) / r.height),
          width: clip(box.width / r.width),
          height: clip(box.height / r.height),
        },
        viewport: { width: innerWidth, height: innerHeight, scroll_x: scrollX, scroll_y: scrollY },
      }
    : { type: 'element' as const, selector: selectorFor(el), quote: quoteOf(el) }
  selected = spot
  pinned = true
  pointAt(area)
  const attempt = ++epoch
  const pick = { ...spot, context, x, y, box: area.toJSON() }
  if (crop) {
    const png = await capture({ rect: box }).catch(() => undefined)
    if (attempt === epoch) send('pick', { ...pick, png })
    return
  }
  // The editor opens immediately. A staged note still owns its image after the next pick.
  const { port1, port2 } = new MessageChannel()
  send('pick', pick, port2)
  const png = await capture(elementShot(el, r, x, y, ink)).catch(() => undefined)
  port1.postMessage(png)
  port1.close()
}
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
window.addEventListener('keydown', (e) => {
  if (canvas === 'focused' && !enabled && exitFocusShortcut(e)) send('gesture', { gesture: { kind: 'escape' } })
})
window.addEventListener(
  'keydown',
  (e) => {
    if (!enabled) {
      if (canvas && markShortcut(e)) {
        e.preventDefault()
        e.stopImmediatePropagation()
        send('gesture', { gesture: { kind: 'mark' } })
      }
      return
    }
    const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]
    if (e.key === 'Escape' && drag) cancelDrag()
    else if (e.key === 'Escape' || markShortcut(e)) {
      epoch++
      send('cancel', {})
    } else if (!pinned && by) step(by)
    else if (!pinned && e.key === 'Enter' && document.activeElement !== document.body) {
      const el = document.activeElement!
      const { x, y, width, height } = el.getBoundingClientRect()
      void choose(el, x + width / 2, y + height / 2)
    } else return
    e.preventDefault()
    e.stopImmediatePropagation()
  },
  true,
)

function request<T extends 'result' | 'submit'>(type: T, data: PageMessages[T]) {
  const { port1, port2 } = new MessageChannel()
  return new Promise<unknown>((resolve, reject) => {
    port1.onmessage = ({ data }) => {
      port1.close()
      if (data.ok) resolve(data.payload)
      else reject(new Error('Artiflux could not access this result.'))
    }
    send(type, data, port2)
  })
}

if (parent !== window && !location.pathname.startsWith('/content/draft-')) {
  Object.assign(window, {
    artiflux: {
      setContext(value: Record<string, unknown> | null) {
        context = value == null ? undefined : JSON.parse(JSON.stringify(value))
      },
      getResult(key: string) {
        return request('result', { key })
      },
      async submit(key: string, payload: unknown) {
        try {
          await request('submit', { key, payload: JSON.parse(JSON.stringify(payload)) })
          return true
        } catch {
          return false
        }
      },
    },
  })
}
