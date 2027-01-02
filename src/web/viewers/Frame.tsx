import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Position } from '../../core/model.ts'
import { contentUrl, localFile } from '../../core/refs.ts'
import type { Surface } from '../annotation/surface.ts'
import { requestId } from '../annotation/useReviewWrite.ts'
import { identity, readResult, writeResult } from '../client.ts'
import type { HostMessages, HtmlAnchor, PageMessage, PageMessages } from '../messages.ts'
import { notify } from '../ui/index.tsx'
import { token } from '../ui/tokens.ts'
import type { OpenFile } from '../useDelivery.ts'
import './Frame.css'

const ink = token('--focus-ink')
const radius = token('--radius-sm')

/** Cloning lets through values the window cannot show or send, such as cycles and big integers. */
function plain(value: unknown) {
  try {
    JSON.stringify(value)
    return true
  } catch {
    return false
  }
}
function toRect(value: unknown) {
  const { x, y, width, height } = Object(value)
  return [x, y, width, height].every(Number.isFinite) ? { x, y, width, height } : undefined
}

function png(value: unknown) {
  return typeof value === 'string' && value.startsWith('data:image/png;base64,') ? value : undefined
}

function anchor(spot?: Position): HtmlAnchor | undefined {
  if (spot?.type === 'element') return { type: spot.type, selector: spot.selector, quote: spot.quote }
  if (spot?.type === 'region' && spot.selector)
    return { type: spot.type, selector: spot.selector, rect: spot.rect }
  return undefined
}

function contextImage(port: MessagePort) {
  return new Promise<string | undefined>((resolve) => {
    // Switching Views can destroy the page before it finishes drawing.
    const timer = setTimeout(finish, 1500)
    function finish(image?: string) {
      clearTimeout(timer)
      port.close()
      resolve(image)
    }
    port.onmessage = ({ data }) => finish(png(data))
  })
}

export function Frame({
  surface: s,
  onFile,
  hash,
  search,
}: {
  surface: Surface
  hash?: string
  search?: string
  onFile: OpenFile
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const me = useQuery(identity).data!
  const storageKey = JSON.stringify(['artiflux', me.name, s.view.id])
  const active = useRef(false)
  const followed = useRef<string>(undefined)
  const [blocked, setBlocked] = useState<string[]>([])
  function send<Type extends keyof HostMessages>(type: Type, data: HostMessages[Type]) {
    frame.current?.contentWindow?.postMessage({ ...data, type: `artiflux:${type}` }, '*')
  }
  const canvas = s.canvas && (s.canvas.focused ? 'focused' : 'overview')
  function mode() {
    if (s.selection) return
    if (s.keys) frame.current?.focus()
    send('mode', { canvas, enabled: s.mark, keys: s.keys, ink, radius })
  }
  function focus() {
    const spot = anchor(s.focus?.spot)
    if (spot) send('focus', { spot })
  }
  function pins() {
    const pins = s.pins.flatMap(({ id, positions }) => {
      const spot = anchor(positions[0])
      return spot ? [{ id, spot }] : []
    })
    send('pins', { pins, ink })
  }
  useEffect(mode, [canvas, s.mark, s.keys, Boolean(s.selection)])
  useEffect(focus, [s.focus])
  useEffect(pins, [s.pins])
  const message = useEffectEvent((e: MessageEvent) => {
    const node = frame.current
    if (!node || e.source !== node.contentWindow || e.origin !== 'null' || !e.data) return
    const data = e.data as PageMessage
    if (data.type === 'artiflux:gesture' && active.current && data.gesture)
      return s.canvas?.gesture(node, data.gesture as PageMessages['gesture']['gesture'], e.ports[0])
    if (data.type === 'artiflux:page' || data.type === 'artiflux:link') {
      if (data.type === 'artiflux:page') active.current = false
      const target = localFile(s.view.content, String(data.url), url)
      if (!target || !s.view.files.some((f) => f.path === target.path)) {
        if (data.type === 'artiflux:page') node.src = 'about:blank'
        return notify('本次交付里找不到该文件')
      }
      if (data.type === 'artiflux:page') {
        setBlocked([])
        if (target.path === s.file) {
          active.current = true
          if (s.canvas && target.url.href !== src) {
            followed.current = target.url.href
            onFile(target.path, { hash: target.hash, search: target.search })
          }
          return
        }
      }
      return onFile(target.path, { hash: target.hash, search: target.search })
    }
    if (data.type === 'artiflux:scroll') {
      if (typeof data.top === 'number' && typeof data.left === 'number' && Number.isFinite(data.top + data.left))
        s.frameScroll.current = { top: data.top, left: data.left }
      return
    }
    if (data.type === 'artiflux:blocked') {
      const url = String(data.url).slice(0, 512)
      return setBlocked((urls) => (urls.includes(url) || urls.length >= 20 ? urls : [...urls, url]))
    }
    if (data.type === 'artiflux:storage' && active.current) {
      const { key, value } = data
      if ((key !== null && typeof key !== 'string') || (value !== null && typeof value !== 'string')) return
      try {
        if (key === null) localStorage.removeItem(storageKey)
        else {
          const items = new Map<string, string>(JSON.parse(localStorage.getItem(storageKey) ?? '[]'))
          if (value === null) items.delete(key)
          else items.set(key, value)
          localStorage.setItem(storageKey, JSON.stringify([...items]))
        }
        if (s.canvas)
          for (const other of node.closest('.canvas')!.querySelectorAll('iframe')) {
            if (other !== node) other.contentWindow?.postMessage({ type: 'artiflux:storage', key, value }, '*')
          }
      } catch {
        notify('浏览器无法保存本页的本地状态')
      }
      return
    }
    if (data.type === 'artiflux:submit' || data.type === 'artiflux:result') {
      const port = e.ports[0]
      if (!port) return
      const fail = () => port.postMessage({ ok: false })
      const { key } = data
      if (!active.current || s.mode !== 'review' || typeof key !== 'string') return fail()
      if (data.type === 'artiflux:result')
        return void readResult(s.view.id, key).then((payload) => port.postMessage({ ok: true, payload }), fail)
      if (!plain(data.payload)) return fail()
      return void writeResult({
        ref: s.view.ref,
        target: s.file,
        key,
        payload: data.payload,
        request_id: requestId(),
      }).then(() => port.postMessage({ ok: true }), fail)
    }
    if (s.selection) return
    if (data.type === 'artiflux:miss') return notify('页面内容已变化，请核对原文')
    if (data.type === 'artiflux:pin') {
      const note = s.pins.find((n) => n.id === data.id)
      if (note) s.onFocus(note)
      return
    }
    if (s.mode !== 'review') return
    if (data.type === 'artiflux:cancel') {
      node.blur()
      return s.onCancel()
    }
    if (data.type !== 'artiflux:pick' || !s.mark) return
    const { x, y, selector, quote } = data
    const box = toRect(data.box),
      area = toRect(data.rect)
    if (
      !box ||
      (data.rect && !area) ||
      typeof x !== 'number' ||
      typeof y !== 'number' ||
      !Number.isFinite(x + y) ||
      typeof selector !== 'string' ||
      !plain([data.context, data.viewport])
    )
      return
    const { context, viewport } = data as PageMessages['pick']
    const rect = node.getBoundingClientRect()
    const scale = rect.width / node.clientWidth
    const pick = {
      x: rect.left + x * scale,
      y: rect.top + y * scale,
      box: new DOMRect(rect.left + box.x * scale, rect.top + box.y * scale, box.width * scale, box.height * scale),
    }
    if (area)
      s.onPick({
        ...pick,
        positions: [{ type: 'region', selector, context, rect: area, viewport }],
        png: png(data.png),
      })
    else if (typeof quote === 'string')
      s.onPick({
        ...pick,
        positions: [{ type: 'element', selector, quote, context }],
        contextImage: e.ports[0] && contextImage(e.ports[0]),
      })
  })
  useLayoutEffect(() => {
    window.addEventListener('message', message)
    return () => window.removeEventListener('message', message)
  }, [])
  const draft = s.view.ref.startsWith('draft:')
  const url = new URL(contentUrl(s.view, s.file), location.origin)
  url.search = search ?? ''
  url.hash = hash ?? ''
  const src = url.href
  // A live HTML page can load any sibling asset. Only reload its iframe on manifest changes.
  const assets = draft ? s.view.files : undefined
  // Set the name before insertion. Changing the attribute later cannot seed the browsing context.
  const name = useMemo(() => {
    try {
      return `artiflux:${localStorage.getItem(storageKey) ?? '[]'}`
    } catch {
      return ''
    }
  }, [storageKey, assets])
  useLayoutEffect(() => {
    if (followed.current === src) {
      followed.current = undefined
      return
    }
    active.current = false
    s.frameScroll.current = undefined
    frame.current!.src = src
  }, [src, assets, storageKey])
  return (
    <>
      {!!blocked.length && (
        <details className="blocked" data-artiflux-overlay="">
          <summary>
            <ChevronRight className="disclosure" />
            {blocked.length} {s.canvas ? '项未加载' : '项外部或缺失的内容未加载，画面可能不完整'}
          </summary>
          {blocked.map((url) => (
            <code key={url}>{url}</code>
          ))}
        </details>
      )}
      <iframe
        key={name}
        name={name}
        ref={frame}
        title="Artifact"
        sandbox="allow-scripts allow-forms"
        onLoad={() => {
          mode()
          if (s.scroll) send('scroll', s.scroll)
          focus()
          pins()
        }}
      />
    </>
  )
}
