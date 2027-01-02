import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, Maximize } from 'lucide-react'
import {
  type CSSProperties,
  type RefObject,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { type Canvas, type CanvasNode, readCanvas } from '../../core/canvas.ts'
import type { NodeRef } from '../../core/inputs.ts'
import { format } from '../../core/model.ts'
import type { Surface } from '../annotation/surface.ts'
import { original } from '../client.ts'
import type { CanvasGesture } from '../messages.ts'
import { notify, Tool } from '../ui/index.tsx'
import type { OpenFile, Visit } from '../useDelivery.ts'
import Document from '../viewers/Markdown.tsx'
import { TextReview } from '../viewers/TextReview.tsx'
import { Viewer } from '../viewers/Viewer.tsx'
import { Dots } from './Dots.tsx'
import { bounds, maxScale } from './geometry.ts'
import { exitFocusShortcut, gestures } from './gestures.ts'
import { useCamera } from './useCamera.ts'
import { useCanvasReview } from './useCanvasReview.tsx'
import { Zoom } from './Zoom.tsx'
import './Canvas.css'

type Props = {
  surface: Surface
  camera: RefObject<Visit['camera']>
  visit: Visit
  corner: HTMLElement | null
  onFile: OpenFile
  onFocusBoard: (id?: string) => void
  onMark: () => void
}

export default function CanvasView(props: Props) {
  const { view, file } = props.surface
  const record = view.files.find((f) => f.path === file)!
  const { data, error } = useQuery({
    ...original(view, file, record.oid),
    select: useMemo(
      () => (text: string) => readCanvas(file, text, new Set(view.files.map((f) => f.path))),
      [file, view.files],
    ),
  })
  if (error)
    return (
      <p role="alert" className="empty">
        {error.message}
      </p>
    )
  if (!data) return <p className="empty waiting">读取画布…</p>
  return <Board key={record.oid} {...props} canvas={data} />
}

function Board({
  canvas,
  surface: s,
  camera,
  visit,
  onFile,
  onFocusBoard,
  onMark,
  corner,
}: Props & { canvas: Canvas }) {
  const extent = useMemo(() => bounds(canvas.nodes), [canvas])
  const { view, world, dots, frame, pan, scale, restore, percent } = useCamera(camera, extent)
  const [pages, setPages] = useState(new Map<string, NodeRef['page']>())
  const review = useCanvasReview(s, canvas, view, world, pages)
  const focused = visit.board ? canvas.nodes.find((n) => n.id === visit.board) : undefined
  const spot = s.focus?.spot
  useLayoutEffect(() => {
    if (visit.board && !focused) return onFocusBoard()
    const id = spot?.node?.id ?? visit.hash
    if (focused) frame(focused, maxScale)
    else if (visit.camera) restore(visit.camera)
    else if (spot?.type === 'canvas_region') frame(spot.rect)
    else if (spot?.type === 'canvas_point') frame({ x: spot.x, y: spot.y, width: 1, height: 1 })
    else if (id) {
      const node = canvas.nodes.find((n) => n.id === id)
      if (node) frame(node)
      else {
        notify(`这张画布里找不到「${id}」`)
        if (!camera.current) frame()
      }
    } else frame()
  }, [canvas, visit, s.focus])
  useLayoutEffect(() => {
    const refs = spot?.type === 'canvas_region' ? spot.nodes : spot?.node ? [spot.node] : undefined
    if (refs)
      setPages((current) => {
        const next = new Map(current)
        for (const n of refs) next.set(n.id, n.page)
        return next
      })
  }, [s.focus])

  const onEscape = useEffectEvent((e: KeyboardEvent) => {
    if (!s.mark && !s.selection && exitFocusShortcut(e)) onFocusBoard()
  })
  function handle(gesture: CanvasGesture, iframe?: HTMLIFrameElement) {
    const root = view.current!
    if (gesture.kind === 'escape') {
      if (focused && !s.mark && !s.selection) onFocusBoard()
      return
    }
    if (gesture.kind === 'mark') {
      if (s.mode === 'review' && !s.selection) onMark()
      return
    }
    if (focused) return
    if (gesture.kind === 'grab') return void root.toggleAttribute('data-grab', gesture.held)
    if (gesture.kind === 'pan' && Number.isFinite(gesture.dx + gesture.dy)) pan(gesture.dx, gesture.dy)
    if (gesture.kind === 'zoom' && Number.isFinite(gesture.x + gesture.y + gesture.factor)) {
      const r = root.getBoundingClientRect()
      const f = iframe?.getBoundingClientRect()
      const x = f && iframe ? f.x + (gesture.x * f.width) / iframe.clientWidth : gesture.x
      const y = f && iframe ? f.y + (gesture.y * f.height) / iframe.clientHeight : gesture.y
      scale(gesture.factor, { x: x - r.x, y: y - r.y })
    }
  }
  useLayoutEffect(() => {
    if (focused) {
      window.addEventListener('keydown', onEscape)
      return () => window.removeEventListener('keydown', onEscape)
    }
    return gestures(
      view.current!,
      handle,
      review.cancel,
      (el) =>
        !s.mark &&
        !el.closest('.reader,.timeline,.data-tools,.sound,.pin,.blocked,a,.picture:has(video),button,input'),
    )
  }, [s.mark, focused])

  // Choose once on entry. A pointer drag can move focus and must not restart the frame's selection.
  const keyboardNode = useMemo(
    () =>
      s.keys &&
      (focused?.id ??
        document.activeElement?.closest<HTMLElement>('[data-node]')?.dataset.node ??
        canvas.nodes.find((n) => n.type === 'file' || n.type === 'text')?.id),
    [s.keys, canvas, focused],
  )
  // The zoom percentage and the live selection change on every move. Keep them out of the viewers.
  const content = useMemo(() => {
    return canvas.nodes.map((n) => (
      <Node
        key={n.id}
        node={n}
        surface={s}
        keys={n.id === keyboardNode}
        focused={focused}
        onFocusBoard={onFocusBoard}
        page={pages.get(n.id)}
        onGesture={(f, g, port) => (g.kind === 'box' ? review.gesture(f, g, port) : handle(g, f))}
        onFile={(path, { hash, search } = {}) => {
          if (!s.view.files.some((f) => f.path === path)) return notify('本次交付里找不到该文件')
          if (format(path) === 'canvas') {
            if (path === s.file && hash && !canvas.nodes.some((n) => n.id === hash))
              return notify(`这张画布里找不到「${hash}」`)
            return onFile(path, { hash, search })
          }
          setPages((current) => new Map(current).set(n.id, { path, hash, search }))
        }}
      />
    ))
  }, [canvas, pages, s, keyboardNode, onFile, focused, onFocusBoard])
  return (
    <>
      <div
        className="canvas"
        ref={view}
        tabIndex={-1}
        data-focused={focused?.id}
        data-mark={s.mark || undefined}
        data-editing={s.selection ? '' : undefined}
        {...(!focused && review.events)}
      >
        <Dots ref={dots} />
        <div className="canvas-world" ref={world}>
          {content}
          {!focused && review.ink}
        </div>
        {!canvas.nodes.length && <div className="empty">画布为空</div>}
      </div>
      {!focused && !s.selection && corner && (
        <Zoom corner={corner} percent={percent} scale={scale} fit={() => frame()} />
      )}
    </>
  )
}

const colors = ['#c85852', '#d77c38', '#c89c20', '#559565', '#378ea4', '#8b68bf']

function Node({
  surface: s,
  node: n,
  focused,
  onFocusBoard,
  page,
  onFile,
  onGesture,
  keys,
}: {
  surface: Surface
  node: CanvasNode
  focused?: CanvasNode
  onFocusBoard: (id: string) => void
  page?: NodeRef['page']
  onFile: OpenFile
  onGesture: NonNullable<Surface['canvas']>['gesture']
  keys: boolean
}) {
  const scroll = useRef<Visit['scroll']>(undefined)
  const style = {
    left: n.x,
    top: n.y,
    width: n.width,
    height: n.height,
    '--node-color': colors[Number(n.color) - 1] ?? n.color,
  } as CSSProperties
  const file = page?.path ?? (n.type === 'file' ? n.file : s.file)
  const hash = page ? page.hash : n.type === 'file' ? n.subpath?.slice(1) : undefined
  const ref = { id: n.id, page }
  function matches(node?: NodeRef) {
    return (
      node?.id === n.id &&
      (node.page?.path ?? node.file ?? s.file) === file &&
      (node.page ? node.page.hash || '' : (node.subpath?.slice(1) ?? '')) === (hash || '') &&
      (node.page?.search ?? '') === (page?.search ?? '')
    )
  }
  const surface: Surface = {
    ...s,
    file,
    keys,
    frameScroll: scroll,
    scroll: undefined,
    canvas: { focused: focused === n, gesture: onGesture },
    focus: matches(s.focus?.spot?.node) ? s.focus : undefined,
    pins: s.pins.filter((note) => matches(note.positions[0]?.node)),
    selection: s.selection?.positions[0]?.node?.id === n.id ? s.selection : undefined,
    onPick: (pick, more) => {
      if (s.selection && s.selection.positions[0]?.node?.id !== n.id) return
      const positions = pick.positions.length
        ? pick.positions.map((p) => ({ ...p, node: ref }))
        : [{ type: 'canvas_point' as const, x: n.x + n.width / 2, y: n.y + n.height / 2, node: ref }]
      s.onPick({ ...pick, positions }, more)
    },
  }
  return (
    <div
      className="canvas-node"
      inert={!!focused && focused !== n}
      data-node={n.id}
      data-kind={page ? 'file' : n.type}
      data-color={n.color}
      style={style}
    >
      {!focused &&
        !s.mark &&
        !s.selection &&
        (n.type === 'text' || (n.type === 'file' && format(file) !== 'canvas')) && (
          <Tool
            label="聚焦画板"
            className="icon board-focus"
            data-artiflux-overlay=""
            onClick={() => onFocusBoard(n.id)}
          >
            <Maximize />
          </Tool>
        )}
      {page || n.type === 'file' ? (
        format(file) === 'canvas' ? (
          <button type="button" onClick={() => onFile(file, { hash })}>
            {file} <ArrowUpRight />
          </button>
        ) : (
          <Viewer key={file} surface={surface} hash={hash} search={page?.search} onFile={onFile} />
        )
      ) : n.type === 'group' ? (
        n.label && <span className="group-label">{n.label}</span>
      ) : (
        <TextReview surface={surface}>
          <Document text={n.text} file={s.file} view={s.view} onFile={onFile} embedded />
        </TextReview>
      )}
    </div>
  )
}
