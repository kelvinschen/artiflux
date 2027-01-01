import { ChevronRight } from 'lucide-react'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import type { Result, Surface } from '../annotation/surface.ts'
import { contentUrl } from '../client.ts'
import type { HostMessages, PageMessage, PageMessages } from '../messages.ts'
import { notify } from '../ui/index.tsx'
import { token } from '../ui/tokens.ts'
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

export function Frame({
  surface: s,
  onResult,
  onFile,
}: {
  surface: Surface
  onResult: (result: Result) => void
  onFile: (file: string) => void
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  // The file this frame already moved to by itself.
  const moved = useRef<string>(undefined)
  const [blocked, setBlocked] = useState<string[]>([])
  function send<Type extends keyof HostMessages>(type: Type, data: HostMessages[Type]) {
    frame.current?.contentWindow?.postMessage({ ...data, type: `artiflux:${type}` }, '*')
  }
  function mode() {
    if (s.selection) return
    if (s.keys) frame.current?.focus()
    send('mode', { enabled: s.mark, keys: s.keys, ink, radius })
  }
  function focus() {
    if (s.focus?.spot) send('focus', { spot: s.focus.spot })
  }
  function pins() {
    send('pins', { pins: s.pins.map((n) => ({ id: n.id, spot: n.positions[0] })), ink })
  }
  useEffect(mode, [s.mark, s.keys, Boolean(s.selection)])
  useEffect(focus, [s.focus])
  useEffect(pins, [s.pins])
  const message = useEffectEvent((e: MessageEvent) => {
    const node = frame.current
    if (!node || e.source !== node.contentWindow || !e.data) return
    const data = e.data as PageMessage
    if (data.type === 'artiflux:page') {
      setBlocked([])
      const path = decodeURIComponent(new URL(String(data.url)).pathname)
      const file = s.view.files.find((f) => s.view.content + f.path === path)?.path
      if (!file) {
        node.src = 'about:blank'
        return notify('页面试图离开本次交付，已停止加载')
      }
      if (file === s.file) return
      moved.current = file
      return onFile(file)
    }
    if (data.type === 'artiflux:blocked') {
      const url = String(data.url).slice(0, 512)
      return setBlocked((urls) => (urls.includes(url) || urls.length >= 20 ? urls : [...urls, url]))
    }
    const busy = node.closest('[hidden]') || s.selection
    if (data.type === 'artiflux:submit') {
      const answer = (saved: boolean) => send('answer', { saved })
      // Only a reviewer acting inside the page can raise the confirmation.
      const acting = navigator.userActivation.isActive && document.activeElement === node
      if (busy || s.mode !== 'review' || !acting || typeof data.key !== 'string' || !plain(data.payload))
        return answer(false)
      return onResult({ key: data.key, payload: data.payload, answer })
    }
    if (busy) return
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
      typeof quote !== 'string' ||
      !plain([data.context, data.viewport])
    )
      return
    const { context, viewport } = data as PageMessages['pick']
    const rect = node.getBoundingClientRect()
    s.onPick({
      x: rect.left + x,
      y: rect.top + y,
      box: new DOMRect(rect.left + box.x, rect.top + box.y, box.width, box.height),
      positions: [
        area
          ? { type: 'region', selector, quote, context, rect: area, viewport }
          : { type: 'element', selector, quote, context },
      ],
      png: typeof data.png === 'string' && data.png.startsWith('data:image/png;base64,') ? data.png : undefined,
    })
  })
  useEffect(() => {
    window.addEventListener('message', message)
    return () => window.removeEventListener('message', message)
  }, [])
  const draft = s.view.ref.startsWith('draft:')
  const base = s.mode === 'original'
  const src = contentUrl(s.view, s.file) + (base ? '?readonly' : '')
  // A live HTML page can load any sibling asset. Only reload its iframe on manifest changes.
  const assets = draft ? s.view.files : undefined
  useLayoutEffect(() => {
    const arrived = moved.current === s.file
    moved.current = undefined
    if (!arrived) frame.current!.src = src
  }, [src, assets])
  return (
    <>
      {!!blocked.length && (
        <details className="blocked">
          <summary>
            <ChevronRight className="disclosure" />
            {blocked.length} 项外部或缺失的内容未加载，画面可能不完整
          </summary>
          {blocked.map((url) => (
            <code key={url}>{url}</code>
          ))}
        </details>
      )}
      <iframe
        ref={frame}
        title={base ? '对比原版' : 'Artifact'}
        sandbox="allow-scripts allow-forms"
        onLoad={() => {
          mode()
          focus()
          pins()
        }}
      />
    </>
  )
}
