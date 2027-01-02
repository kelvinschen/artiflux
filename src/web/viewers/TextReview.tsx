import {
  type KeyboardEvent,
  memo,
  type PointerEvent,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import type { Position } from '../../core/model.ts'
import { Pin } from '../annotation/Pin.tsx'
import type { Surface } from '../annotation/surface.ts'
import { useFlash } from '../annotation/useFlash.ts'
import { scrollBehavior } from '../ui/index.tsx'
import { locateSpot, pick, selectable, sourceSpan } from './anchors.ts'

export const Lines = memo(function Lines({ text }: { text: string }) {
  const lines = text.replace(/\r?\n$/, '').split(/\r?\n/)
  return (
    <div className="source-lines">
      {lines.map((s, i) => (
        <div key={i} data-source={i + 1}>
          {s}
          {'\n'}
        </div>
      ))}
    </div>
  )
})

function relativeToSheet(root: HTMLElement, rect: DOMRect) {
  const base = root.getBoundingClientRect()
  const scale = base.width / root.offsetWidth || 1
  return {
    left: (rect.left - base.left) / scale,
    top: (rect.top - base.top) / scale,
    width: rect.width / scale,
    height: rect.height / scale,
  }
}

function position(root: HTMLElement, p: Position) {
  const found = locateSpot(root, p)
  if (!found) return
  return { ...found, ...relativeToSheet(root, found.rect) }
}

function Ink({ surface, root, drag }: { surface: Surface; root: HTMLElement; drag?: Position }) {
  const { focus, selection, pins } = surface
  const [flash, showFlash] = useFlash<Position>()
  const [, resize] = useState(0)
  const follow = useRef<() => void>(undefined)
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => {
      follow.current?.()
      resize((n) => n + 1)
    })
    const prose = root.querySelector('.prose')
    observer.observe(prose ?? root)
    if (prose) observer.observe(root.parentElement!)
    return () => observer.disconnect()
  }, [root])
  useLayoutEffect(() => {
    const body = root.querySelector('.grid-data tbody')
    if (!body || (!pins.length && !flash)) return
    const observer = new MutationObserver(() => resize((n) => n + 1))
    observer.observe(body, { childList: true })
    return () => observer.disconnect()
  }, [root, pins.length, flash])
  useLayoutEffect(() => {
    if (!focus?.spot) return
    if (focus.spot.type === 'json') {
      const node = root.querySelector(`[data-pointer="${CSS.escape(focus.spot.pointer)}"]`)
      for (let group = node?.closest('details'); group; group = group.parentElement?.closest('details'))
        group.open = true
    }
    const spot = focus.spot
    const area = root.parentElement!
    let last: number | undefined
    let clear: (() => void) | undefined
    function align() {
      const loc = position(root, spot)
      if (!loc) return
      const space = area.clientHeight - loc.height
      const desired = loc.top - (space < 0 ? 32 : space / 2)
      const top = Math.max(0, Math.min(area.scrollHeight - area.clientHeight, desired))
      if (top === last) return
      if (last === undefined) {
        const rect = loc.node.getBoundingClientRect()
        if (rect.left < area.getBoundingClientRect().left || rect.right > area.getBoundingClientRect().right)
          loc.node.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'instant' })
        if (Math.abs(area.scrollTop - top) > area.clientHeight)
          area.scrollTop = top + Math.sign(area.scrollTop - top) * area.clientHeight * 0.4
      }
      area.scrollTo({ top, behavior: last === undefined ? scrollBehavior() : 'instant' })
      last = top
      clear?.()
      clear = showFlash(spot)
    }
    align()
    // Lazy images and diagrams can shift the target. Hand scrolling back on the first gesture.
    const controller = new AbortController()
    function stop() {
      follow.current = undefined
      controller.abort()
    }
    if (root.querySelector('.prose')) {
      follow.current = align
      for (const event of ['wheel', 'pointerdown', 'keydown'])
        area.addEventListener(event, stop, { signal: controller.signal, passive: true })
    }
    return () => {
      stop()
      clear?.()
    }
  }, [focus, root])
  const positions = drag
    ? [...(selection?.positions ?? []), drag]
    : (selection?.positions ?? (flash ? [flash] : []))
  const hits = positions.map((p) => position(root, p)).filter((p) => p !== undefined)
  // Match ::selection and ::highlight exactly. Commit the live range before the textarea takes focus.
  useLayoutEffect(() => {
    const ranges = hits.flatMap((h) => (h.range ? [h.range] : []))
    if (!ranges.length) return
    CSS.highlights.set('review', new Highlight(...ranges))
    return () => {
      CSS.highlights.delete('review')
    }
  })
  return (
    <>
      {hits.map((h, i) => (
        <div
          key={i}
          aria-hidden
          className={h.range ? 'margin-ink' : 'line-ink'}
          data-image={h.node instanceof HTMLImageElement || undefined}
          data-flash={(flash && !selection && !drag) || undefined}
          style={{ top: h.top, height: h.height, left: h.range ? 13 : h.left, width: h.range ? 3 : h.width }}
        />
      ))}
      {pins.flatMap((note) =>
        note.positions.map((p, i) => {
          const h = position(root, p)
          return h ? (
            <Pin
              key={`${note.id}-${i}`}
              note={note}
              style={{ top: h.top, left: Math.max(1, h.left - 24) }}
              onClick={() => surface.onFocus(note, i)}
            />
          ) : null
        }),
      )}
    </>
  )
}

export function TextReview({
  surface,
  children,
  lines,
}: {
  surface: Surface
  children: ReactNode
  lines?: boolean
}) {
  const { mark, keys, onPick, selection } = surface
  const [root, setRoot] = useState<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    if (root && surface.scroll) root.parentElement!.scrollTo(surface.scroll)
  }, [root])
  const start = useRef<HTMLElement | null>(null)
  const [drag, setDrag] = useState<Position>()
  const [native, setNative] = useState(false)
  const live = useRef<HTMLDivElement>(null)
  const scrollFrame = useRef(0)
  const cursor = useRef<HTMLElement>(undefined)
  function clearCursor() {
    cursor.current?.removeAttribute('tabindex')
    cursor.current = undefined
  }
  function candidate() {
    return (
      cursor.current ??
      root?.querySelector<HTMLElement>(
        `:is(${selectable}):hover:not(:has([data-block]:hover, img[data-image]:hover))`,
      )
    )
  }
  useLayoutEffect(() => {
    const guide = live.current
    if (!native || !root || !guide) return
    function paint() {
      const selection = getSelection()
      if (!guide || !root) return
      if (!selection?.rangeCount || selection.isCollapsed) {
        guide.style.height = '0px'
        CSS.highlights.delete('drag')
        return
      }
      const range = selection.getRangeAt(0)
      const rect = relativeToSheet(root, range.getBoundingClientRect())
      CSS.highlights.set('drag', new Highlight(range))
      guide.style.top = `${rect.top}px`
      guide.style.height = `${rect.height}px`
    }
    paint()
    document.addEventListener('selectionchange', paint)
    return () => {
      document.removeEventListener('selectionchange', paint)
      CSS.highlights.delete('drag')
    }
  }, [native, root])
  useLayoutEffect(() => {
    if (!mark) {
      start.current = null
      clearCursor()
      setNative(false)
      setDrag(undefined)
    }
    return () => cancelAnimationFrame(scrollFrame.current)
  }, [mark])
  /** Move the keyboard to the next piece of content that can carry a note. */
  function step(by: number) {
    const items = [...root!.querySelectorAll<HTMLElement>(selectable)].filter(
      (el) => !el.hasAttribute('data-block') || el.textContent.trim() || !el.querySelector('img[data-image]'),
    )
    const { top } = root!.parentElement!.getBoundingClientRect()
    let at = items.indexOf(candidate()!)
    if (at < 0) {
      at = items.findIndex((el) => el.checkVisibility() && el.getBoundingClientRect().bottom > top)
      by = 0
    }
    do at += by
    while (items[at] && !items[at].checkVisibility())
    if (!items[at]) return
    if (cursor.current !== items[at]) clearCursor()
    cursor.current = items[at]
    items[at].tabIndex = -1
    items[at].focus({ preventScroll: by === 0 })
  }
  useLayoutEffect(() => {
    if (keys && root && !selection) step(0)
  }, [root, keys, !selection])
  function key(e: KeyboardEvent<HTMLElement>) {
    if (!mark || selection) return
    const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]
    if (by) step(by)
    else if (e.key === 'Enter' && (e.target === cursor.current || e.target === e.currentTarget)) {
      const el = candidate()
      if (!el) return
      getSelection()?.removeAllRanges()
      const hit = lines ? sourceSpan(el, el, true) : pick(el)
      if (!hit) return
      const box = el.getBoundingClientRect()
      onPick({ extendable: true, positions: [hit], x: box.x + box.width / 2, y: box.bottom, box })
    } else return
    e.preventDefault()
  }
  function row(area: HTMLElement, y: number) {
    const r = area.getBoundingClientRect()
    const hit = document
      .elementsFromPoint(r.left + Math.min(42, r.width / 2), Math.max(r.top + 1, Math.min(r.bottom - 2, y)))
      .find((el): el is HTMLElement => el.hasAttribute('data-source'))
    if (hit) return hit
    return area.querySelector<HTMLElement>(
      y < r.top + 30 ? '[data-source]:first-child' : '[data-source]:last-child',
    )
  }
  function down(e: PointerEvent<HTMLElement>) {
    if (!mark || e.button !== 0 || !e.isPrimary || (selection && !e.shiftKey)) return
    const target = e.target as Element
    if (target.closest('button,input,summary:not([data-pointer])')) return
    // A browser selection can start in a margin or a gap between Markdown blocks.
    const el = target.closest<HTMLElement>(selectable) ?? root?.querySelector<HTMLElement>('.prose')
    if (!el) return
    start.current = el
    e.currentTarget.setPointerCapture(e.pointerId)
    if (el.closest('.prose')) {
      getSelection()?.removeAllRanges()
      setNative(true)
    } else {
      e.preventDefault()
      if (lines) {
        setDrag(sourceSpan(el, el))
      }
    }
  }
  function move(e: PointerEvent<HTMLElement>) {
    // A stationary pointer must not compete with the arrow keys. Moving it hands control back.
    if (cursor.current === document.activeElement && !e.buttons) {
      clearCursor()
      e.currentTarget.focus({ preventScroll: true })
    }
    if (!start.current || !lines || !mark || !e.buttons) return
    const area = e.currentTarget
    const { clientY: y } = e
    const r = area.getBoundingClientRect()
    const speed = Math.min(22, Math.max(0, y - r.bottom + 22)) - Math.min(22, Math.max(0, r.top + 22 - y))
    function update() {
      if (!start.current) return
      const top = area.scrollTop
      if (speed) area.scrollTop += speed
      const end = row(area, y)
      if (end) setDrag(sourceSpan(start.current, end))
      if (top !== area.scrollTop) scrollFrame.current = requestAnimationFrame(update)
    }
    cancelAnimationFrame(scrollFrame.current)
    update()
  }
  function finish(e: PointerEvent<HTMLElement>) {
    const first = start.current
    cancelAnimationFrame(scrollFrame.current)
    start.current = null
    if (!first || !mark || !root) return
    const hit = lines ? sourceSpan(first, row(e.currentTarget, e.clientY) ?? first, true) : pick(first)
    const loc = hit && locateSpot(root, hit)
    // Clearing the page selection after the editor takes focus also erases its caret.
    if (native) getSelection()?.removeAllRanges()
    setDrag(undefined)
    setNative(false)
    if (hit && !e.defaultPrevented)
      onPick(
        { extendable: true, positions: [hit], x: e.clientX, y: e.clientY, box: loc?.rect },
        Boolean(selection),
      )
  }
  return (
    <section
      className="reader"
      data-adjusts="shift"
      aria-label={surface.file}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region needs keyboard focus
      tabIndex={0}
      onKeyDown={key}
      data-mark={mark || undefined}
      data-selecting={native || undefined}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={finish}
      onPointerCancel={() => {
        start.current = null
        setDrag(undefined)
        setNative(false)
      }}
      onClickCapture={(e) => {
        if (mark && (e.target as Element).closest('.prose a,summary[data-pointer]')) {
          e.preventDefault()
          e.stopPropagation()
        }
      }}
      onDragStart={(e) => {
        if (mark) e.preventDefault()
      }}
    >
      <div ref={setRoot} className="sheet">
        {children}
        {native && <div aria-hidden ref={live} className="margin-ink live-guide" />}
        {root && <Ink surface={surface} root={root} drag={drag} />}
      </div>
    </section>
  )
}
