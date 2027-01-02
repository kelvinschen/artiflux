import { AnimatePresence } from 'motion/react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { format, lineFileLimit, webFileLimit } from '../core/model.ts'
import { MarkButton } from './annotation/MarkButton.tsx'
import { Notes } from './annotation/Notes.tsx'
import type { Note } from './annotation/note.ts'
import type { Surface } from './annotation/surface.ts'
import { useAnnotating } from './annotation/useAnnotating.tsx'
import { copyRef } from './client.ts'
import { Dock } from './Dock.tsx'
import { Share } from './Share.tsx'
import { Toolbar } from './Toolbar.tsx'
import { move } from './trash.ts'
import { Button, notify } from './ui/index.tsx'
import { type Delivery, draft, type Visit } from './useDelivery.ts'
import { narrow, useNavigation, usePlace } from './usePlace.ts'
import { Viewer } from './viewers/Viewer.tsx'
import './Workspace.css'

const Canvas = lazy(() => import('./canvas/Canvas.tsx'))

export function Workspace({
  view,
  visit,
  setVisit,
  moved: remote,
  onRemoved,
}: {
  view: Delivery
  visit: Visit
  setVisit: (visit: Visit) => void
  moved?: string
  onRemoved: () => void
}) {
  // Polling can discover the move before the browser finishes copying the link.
  const [sharing, setSharing] = useState(false)
  const moved = sharing ? undefined : remote
  const [showPins, setPins] = useState(false)
  const { pins, file, linked, focus, missing, waiting } = usePlace(view, visit, showPins, setVisit)
  // A narrow window can show either the linked selection or its discussion.
  const [panel, setSide] = useState(visit.side ?? (visit.note ? undefined : false))
  const side = panel ?? (!narrow.matches || (!!linked && !focus?.spot))
  const [source, setSource] = useState(visit.source)
  const [reveal, setReveal] = useState<string>()
  const [arrivals, setArrivals] = useState<NonNullable<Delivery['arrivals']>>([])
  useEffect(() => {
    if (!side && view.arrivals?.length) setArrivals((previous) => [...previous, ...view.arrivals!])
  }, [view.feedback])
  useEffect(() => {
    if (!arrivals.length) return
    if (side) return setArrivals([])
    const timer = window.setTimeout(() => setArrivals([]), 6500)
    return () => clearTimeout(timer)
  }, [arrivals, side])
  const count = new Set(arrivals.map((r) => r.id)).size
  const sender = arrivals.every((r) => r.author === arrivals[0].author) ? arrivals[0]?.author : undefined
  const toggle = useRef<HTMLButtonElement>(null)
  const annotating = useAnnotating(view, file, side, !!moved)
  const { mark, setMark, selection, leave, batch } = annotating
  function unsubmitted() {
    const other = Array.from(
      document.querySelectorAll<HTMLTextAreaElement>('.composer:not([inert]) textarea,.thread textarea'),
      (field) => field.value.trim(),
    )
    const drafts = batch.remark?.message.trim() ? [...batch.staged, batch.remark] : batch.staged
    return [...drafts.map((n) => `${n.target}\n${n.message}`), ...other].filter(Boolean).join('\n\n')
  }
  const [teamPage, setTeamPage] = useState<string>()
  useEffect(() => {
    if (!moved) return
    const page = moved + location.pathname.replace(/^\/a\/[^/]+/, '') + location.search
    if (unsubmitted()) setTeamPage(page)
    else location.replace(page)
  }, [moved])
  useEffect(() => {
    if (batch.save.isError && !selection) setSide(true)
  }, [batch.save.error])
  const pending = view.pending ?? []
  const [corner, setCorner] = useState<HTMLDivElement | null>(null)
  const kind = format(file)
  const lines = kind === 'text' || kind === 'markdown' || kind === 'data'
  const size = view.files.find((f) => f.path === file)?.size ?? 0
  const fileOnly = kind === 'binary' || size > webFileLimit || (lines && size > lineFileLimit)

  const finish = batch.staged.length > 0 && (!!mark || fileOnly)

  function toggleSide() {
    if (annotating.busy) return
    annotating.settle()
    const last = arrivals.at(-1)
    if (!side && last && source !== last.target) setSource(undefined)
    setReveal(!side ? last?.id : undefined)
    setSide(!side)
  }
  function beforeLeave(cross: boolean) {
    if (selection || batch.save.locked || (cross && (batch.staged.length || unsubmitted()))) {
      notify(cross ? '还有未提交的意见，请先提交或取消再切换版本' : '请先完成当前标注')
      return false
    }
    leave()
    return true
  }
  const nav = useNavigation(view, visit, setVisit, file, { side, source }, beforeLeave)
  function focusNote(note: Note, index = 0) {
    setReveal(undefined)
    if (source !== note.target) setSource(undefined)
    if (note.ref === view.ref && !selection) setSide(!narrow.matches)
    nav.focus(note, index)
  }
  const readonly = draft || !!moved
  const surface: Surface = {
    view,
    file,
    mark: Boolean(mark) && !readonly,
    keys: mark === 'keys' && !readonly,
    mode: readonly ? 'readonly' : 'review',
    focus: focus?.note.ref === view.ref ? focus : undefined,
    selection: readonly ? undefined : selection,
    pins: pins.filter((n) => n.target === file && n.ref === view.ref),
    onPick: annotating.pick,
    onFocus: focusNote,
    onCancel: () => setMark(undefined),
    scroll: visit.scroll,
    frameScroll: nav.frameScroll,
  }
  return (
    <>
      {teamPage && (
        <div className="moved" role="alert">
          <span>这份 Artifact 已分享到团队，当前意见尚未提交。</span>
          <Button onClick={() => copyRef(unsubmitted(), notify, '已复制意见')}>复制意见</Button>
          <a target="_blank" rel="noreferrer" href={teamPage}>
            在新页面打开团队版本
          </a>
        </div>
      )}
      <div className="app">
        <Toolbar
          share={!draft && !moved && <Share view={view} open={sharing} setOpen={setSharing} />}
          view={view}
          file={file}
          back={nav.back}
          pending={draft ? undefined : pending.length}
          side={side}
          notice={count && !side ? { sender, count, written: arrivals.some((r) => r.written) } : undefined}
          toggle={toggle}
          onToggle={toggleSide}
          onVersion={nav.version}
          onRemove={
            !moved && view.manageable
              ? async () => {
                  if (unsubmitted() || selection || batch.save.locked) return notify('请先提交或取消正在写的意见')
                  if ((await move([view.id], false)).length) onRemoved()
                }
              : undefined
          }
        />
        <main className="body">
          <div className="stage">
            {waiting ? (
              <p className="empty waiting">正在定位…</p>
            ) : missing ? (
              <div className="empty missing">
                <p>
                  {draft ? '工作稿' : view.ref.split('/')[1]} 没有{visit.file ? '文件' : '入口'}「
                  {visit.file ?? visit.viewTitle ?? visit.view}」
                </p>
                <Button onClick={() => nav.choose(view.views[0].path)}>打开{view.views[0].title}</Button>
                {visit.viewTitle && <Button onClick={() => history.back()}>返回</Button>}
              </div>
            ) : kind === 'canvas' && !fileOnly ? (
              <Suspense fallback={<p className="empty waiting">读取画布…</p>}>
                <Canvas
                  key={file}
                  surface={surface}
                  visit={visit}
                  camera={nav.camera}
                  onFocusBoard={nav.focusBoard}
                  onFile={nav.open}
                  corner={corner}
                  onMark={() => setMark('keys')}
                />
              </Suspense>
            ) : (
              <Viewer key={file} surface={surface} hash={visit.hash} search={visit.search} onFile={nav.open} />
            )}
            <Dock
              views={view.views}
              file={file}
              onChoose={nav.choose}
              marking={Boolean(mark)}
              count={batch.staged.length}
              editing={!!selection}
            >
              {!readonly && !missing && !waiting && !(side && finish) && (
                <MarkButton
                  batch={batch}
                  editing={!!selection}
                  finish={finish}
                  multi={lines}
                  html={kind === 'html'}
                  selectable={!fileOnly}
                  active={Boolean(mark)}
                  onClick={(rect, keys) => {
                    if (fileOnly)
                      return annotating.pick({ x: rect.left + rect.width / 2, y: rect.top, positions: [] })
                    if (narrow.matches) setSide(false)
                    setMark(mark ? undefined : keys ? 'keys' : 'pointer')
                  }}
                />
              )}
            </Dock>
            {kind === 'canvas' && <div className="canvas-corner" ref={setCorner} />}
            {selection && !selection.extendable && <div aria-hidden className="pick-shield" />}
          </div>
        </main>
        <AnimatePresence initial={false}>
          {side && !draft && (
            <Notes
              view={view}
              batch={batch}
              pending={pending}
              source={source}
              onSource={setSource}
              selected={reveal ? undefined : linked}
              reveal={reveal}
              scope={view.scope!}
              arrivals={view.arrivals!}
              file={missing ? '' : file}
              editor={annotating.inline}
              scroll={visit.discussion}
              showPins={showPins}
              onPins={() => setPins(!showPins)}
              onClose={() => {
                toggleSide()
                toggle.current?.focus()
              }}
              onFocus={focusNote}
            />
          )}
        </AnimatePresence>
        {annotating.floating}
      </div>
    </>
  )
}
