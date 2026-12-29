import { useEffect, useEffectEvent, useLayoutEffect, useRef } from 'react'
import { contentUrl } from '../client.ts'
import type { Editor, Surface } from '../review.ts'
import { notify } from '../ui/index.tsx'

const ink = getComputedStyle(document.documentElement).getPropertyValue('--focus-ink').trim()

export function Frame({ surface: s, onEditor }: { surface: Surface; onEditor: (editor: Editor) => void }) {
  const frame = useRef<HTMLIFrameElement>(null)
  function send(type: string, data: object) {
    frame.current?.contentWindow?.postMessage({ ...data, type: `artiflux:${type}` }, '*')
  }
  function mode() {
    if (!s.selection) send('mode', { enabled: s.mark, ink })
  }
  function focus() {
    if (s.focus?.spot) send('focus', s.focus.spot)
  }
  function pins() {
    send('pins', { pins: s.pins.map((n) => ({ id: n.id, spot: n.positions[0], number: n.number })), ink })
  }
  useEffect(mode, [s.mark, Boolean(s.selection)])
  useEffect(focus, [s.focus])
  useEffect(pins, [s.pins])
  const message = useEffectEvent((e: MessageEvent) => {
    const node = frame.current
    if (!node || e.source !== node.contentWindow || !e.data) return
    const data = e.data
    const blocked = node.closest('[hidden]') || s.selection
    if (data.type === 'artiflux:submit') {
      const answer = (saved: boolean) => send('answer', { saved })
      if (blocked || s.readonly || typeof data.key !== 'string') return answer(false)
      return onEditor({ kind: 'result', key: data.key, payload: data.payload, answer })
    }
    if (blocked) return
    if (data.type === 'artiflux:miss') return notify('页面内容已变化，请核对原文')
    if (data.type === 'artiflux:pin') {
      const note = s.pins.find((n) => n.id === data.id)
      if (note) s.onFocus(note)
      return
    }
    if (s.readonly) return
    if (data.type === 'artiflux:asset' && s.mark && e.ports[0]) {
      const port = e.ports[0]
      const file = s.view.files.find((f) => f.path === data.file)
      if (!file || file.size > 16 * 1024 * 1024) return port.postMessage(null)
      fetch(contentUrl(s.view.ref, file.path), { credentials: 'omit', redirect: 'error' })
        .then((r) => (r.ok ? r.blob() : null))
        .then((blob) => port.postMessage(blob))
        .catch(() => port.postMessage(null))
      return
    }
    if (data.type === 'artiflux:cancel') s.onCancel()
    if (
      data.type !== 'artiflux:pick' ||
      !s.mark ||
      !data.box ||
      !Number.isFinite(data.x) ||
      !Number.isFinite(data.y) ||
      typeof data.selector !== 'string' ||
      typeof data.quote !== 'string'
    )
      return
    const rect = node.getBoundingClientRect()
    const element = { quote: data.quote, selector: data.selector, context: data.context }
    const spot = data.rect
      ? { ...element, type: 'region' as const, rect: data.rect, viewport: data.viewport }
      : { ...element, type: 'element' as const }
    onEditor({
      kind: 'note',
      x: rect.left + data.x,
      y: rect.top + data.y,
      box: new DOMRect(rect.left + data.box.x, rect.top + data.box.y, data.box.width, data.box.height),
      positions: [spot],
      png: typeof data.png === 'string' && data.png.startsWith('data:image/png;base64,') ? data.png : undefined,
    })
  })
  useEffect(() => {
    window.addEventListener('message', message)
    return () => window.removeEventListener('message', message)
  }, [])
  const draft = s.view.ref.startsWith('draft-')
  const base = s.readonly && !draft
  const src = contentUrl(s.view.ref, s.file) + (base ? '?readonly' : '')
  // A live HTML page can load any sibling asset. Only reload its iframe on manifest changes.
  const assets = draft ? s.view.files : undefined
  useLayoutEffect(() => {
    frame.current!.src = src
  }, [src, assets])
  return (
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
  )
}
