/** Run at the event source. A wheel event cannot be cancelled across a frame boundary. */
export type Gesture =
  | { kind: 'pan'; dx: number; dy: number }
  | { kind: 'zoom'; x: number; y: number; factor: number }
  | { kind: 'grab'; held: boolean }

export function exitFocusShortcut(e: KeyboardEvent) {
  if (e.key !== 'Escape' || e.repeat || e.isComposing || e.defaultPrevented || document.fullscreenElement)
    return false
  return ![...document.querySelectorAll('dialog[open], [role="dialog"], :popover-open')].some((el) =>
    el.checkVisibility(),
  )
}

function scrolls(target: Element, root: HTMLElement, vertical: boolean) {
  for (let el: Element | null = target; el && el !== root; el = el.parentElement) {
    const more = vertical ? el.scrollHeight > el.clientHeight : el.scrollWidth > el.clientWidth
    if (!more) continue
    const style = getComputedStyle(el)
    if (/auto|scroll/.test(vertical ? style.overflowY : style.overflowX)) return true
  }
  if (root !== document.documentElement) return false
  const axis = vertical ? 'overflowY' : 'overflowX'
  const available = vertical ? root.scrollHeight > innerHeight : root.scrollWidth > innerWidth
  return available && ![root, document.body].some((el) => el && /hidden|clip/.test(getComputedStyle(el)[axis]))
}

export function gestures(
  root: HTMLElement,
  send: (gesture: Gesture) => void,
  cancelSelection: () => void,
  background?: (el: Element) => boolean,
) {
  const controller = new AbortController()
  const capture = { capture: true, signal: controller.signal }
  let space = false
  let drag: { id: number; x: number; y: number } | undefined
  let pinch: number | undefined
  function hand(held: boolean) {
    space = held
    send({ kind: 'grab', held })
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (
        e.code !== 'Space' ||
        e.repeat ||
        e.isComposing ||
        e.defaultPrevented ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey
      )
        return
      if (
        e.target instanceof Element &&
        e.target.closest('input,textarea,select,button,[contenteditable],[role=button],[role=slider]')
      )
        return
      e.preventDefault()
      hand(true)
    },
    capture,
  )
  window.addEventListener(
    'keyup',
    (e) => {
      if (space && e.code === 'Space') hand(false)
    },
    capture,
  )
  window.addEventListener(
    'blur',
    () => {
      if (space) hand(false)
    },
    capture,
  )
  root.addEventListener(
    'wheel',
    (e) => {
      if (!(e.target instanceof Element) || e.defaultPrevented) return
      const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? root.clientHeight : 1
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        send({ kind: 'zoom', x: e.clientX, y: e.clientY, factor: Math.exp(-e.deltaY * scale * 0.004) })
      } else if (!scrolls(e.target, root, Math.abs(e.deltaY) >= Math.abs(e.deltaX))) {
        e.preventDefault()
        send({ kind: 'pan', dx: -e.deltaX * scale, dy: -e.deltaY * scale })
      }
    },
    { ...capture, passive: false },
  )
  // Touchpads report pinch as Ctrl+wheel. A touchscreen sends two contacts instead.
  function touch(e: TouchEvent) {
    if (e.touches.length !== 2) {
      pinch = undefined
      return
    }
    e.preventDefault()
    const [a, b] = e.touches
    const distance = Math.hypot(a.screenX - b.screenX, a.screenY - b.screenY)
    if (pinch && distance) {
      send({
        kind: 'zoom',
        x: (a.clientX + b.clientX) / 2,
        y: (a.clientY + b.clientY) / 2,
        factor: distance / pinch,
      })
    } else {
      drag = undefined
      root.style.cursor = ''
      cancelSelection()
    }
    pinch = distance
  }
  for (const event of ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const)
    root.addEventListener(event, touch, { ...capture, passive: false })
  root.addEventListener(
    'pointerdown',
    (e) => {
      if (!e.isPrimary || !(e.target instanceof Element)) return
      if (
        e.button !== 1 &&
        !(e.button === 0 && (space || root.hasAttribute('data-grab') || background?.(e.target)))
      )
        return
      e.preventDefault()
      e.stopImmediatePropagation()
      drag = { id: e.pointerId, x: e.screenX, y: e.screenY }
      root.setPointerCapture(e.pointerId)
      root.style.cursor = 'grabbing'
    },
    capture,
  )
  root.addEventListener(
    'pointermove',
    (e) => {
      if (!drag || drag.id !== e.pointerId) return
      e.stopImmediatePropagation()
      send({ kind: 'pan', dx: e.screenX - drag.x, dy: e.screenY - drag.y })
      drag.x = e.screenX
      drag.y = e.screenY
    },
    capture,
  )
  function end(e: PointerEvent) {
    if (!drag || drag.id !== e.pointerId) return
    drag = undefined
    root.style.cursor = ''
    e.stopImmediatePropagation()
  }
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    root.addEventListener(event, end, capture)
  return () => {
    if (space) hand(false)
    if (drag) root.style.cursor = ''
    controller.abort()
  }
}
