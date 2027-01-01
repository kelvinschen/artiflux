import { AnimatePresence } from 'motion/react'
import { type ComponentProps, lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { lineFileLimit, type Revision, webFileLimit } from '../core/model.ts'
import { MarkButton } from './annotation/MarkButton.tsx'
import { Notes, type Reveal } from './annotation/Notes.tsx'
import type { Note } from './annotation/note.ts'
import type { Surface } from './annotation/surface.ts'
import { useAnnotating } from './annotation/useAnnotating.tsx'
import { besideUrl, copyRef, urlFor } from './client.ts'
import { format } from './format.ts'
import { Share } from './Share.tsx'
import { Toolbar } from './Toolbar.tsx'
import { Button, notify } from './ui/index.tsx'
import { type Delivery, draft } from './useDelivery.ts'
import { type Place, usePlace } from './usePlace.ts'
import { VersionMenu } from './Versions.tsx'
import { Viewer } from './viewers/Viewer.tsx'
import './Workspace.css'
// Here because the page never loads the styles a lazy module brings.
import './viewers/Diff.css'

const Diff = lazy(() => import('./viewers/Diff.tsx'))

function CompareLabel(props: ComponentProps<typeof VersionMenu>) {
  return (
    <div className="compare-label">
      <VersionMenu {...props} />
    </div>
  )
}

/** One delivery under review: its files, the content on stage and the notes beside it. */
export function Workspace({
  view,
  original,
  moved: remote,
}: {
  view: Delivery
  original?: Delivery
  moved?: string
}) {
  // Polling can discover the move before the browser finishes copying the link.
  const [sharing, setSharing] = useState(false)
  const moved = sharing ? undefined : remote
  const [showPins, setPins] = useState(false)
  const { files, pins, file, source, linked, focus, hash, open } = usePlace(view, original, showPins)
  const [side, setSide] = useState(() => location.pathname.includes('/note@'))
  const [reveal, setReveal] = useState<Reveal>()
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
  const annotating = useAnnotating(view.ref, file, side, !!moved)
  const { mark, setMark, selection, leave, batch } = annotating
  function unsubmitted() {
    const other = Array.from(
      document.querySelectorAll<HTMLTextAreaElement>('.composer:not([inert]) textarea,.thread textarea'),
      (field) => field.value.trim(),
    )
    return [...batch.notes.map((n) => `${n.target ?? '整个版本'}\n${n.message}`), ...other]
      .filter(Boolean)
      .join('\n\n')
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
  const kind = format(file)
  const lines = source || kind === 'markdown' || kind === 'data'
  const size = view.files.find((f) => f.path === file)?.size ?? 0
  const fileOnly = kind === 'binary' || size > webFileLimit || (lines && size > lineFileLimit)

  function toggleSide() {
    if (annotating.busy) return
    annotating.settle()
    const last = arrivals.at(-1)
    setReveal(!side && last ? { note: last.id, whole: arrivals.some((r) => r.target !== file) } : undefined)
    setSide(!side)
  }
  const openFile = useCallback(
    (path: string, place?: Place) => {
      if (open(path, place)) leave()
    },
    [open, leave],
  )
  const discuss = useCallback(
    (path: string) => {
      if (path !== file && !path.endsWith('/')) open(path)
      leave()
      setSide(true)
      setReveal({ path })
    },
    [file, open, leave],
  )
  function focusNote(n: Note, index = 0) {
    if (n.ref !== view.ref && n.ref !== original?.ref) {
      if (n.status === 'open') return location.assign(besideUrl(view.ref, n))
      const url = new URL(urlFor(n.ref, undefined, n.id))
      url.searchParams.set('return', view.ref.split('/v')[1])
      return location.assign(url)
    }
    setReveal(undefined)
    setSide(!matchMedia('(max-width:899px)').matches)
    openFile(n.target ?? file, { note: n, index })
  }
  function stage(revision: Revision) {
    const base = revision === original
    const readonly = base || draft || !!moved
    const surface: Surface = {
      view: revision,
      file,
      mark: Boolean(mark) && !readonly,
      keys: mark === 'keys' && !readonly,
      mode: base ? 'original' : readonly ? 'readonly' : 'review',
      focus: focus?.note.ref === revision.ref ? focus : undefined,
      selection: readonly ? undefined : selection,
      pins: showPins
        ? pins.filter(
            (n) => n.target === file && n.ref === revision.ref && (n.positions[0]?.type === 'source') === source,
          )
        : [],
      onPick: annotating.pick,
      onFocus: focusNote,
      onCancel: () => setMark(undefined),
    }
    return (
      <div className="stage" key={revision.ref} hidden={!!original && source}>
        {original && !source && (
          <CompareLabel
            view={revision}
            file={file}
            left={base ? undefined : original}
            right={base ? view : undefined}
          />
        )}
        <Viewer
          key={kind === 'html' ? kind : file}
          surface={surface}
          comparing={!!original}
          source={source}
          hash={hash}
          onFile={openFile}
          onResult={annotating.propose}
        />
        {!readonly && !(original && source) && files.has(file) && (
          <MarkButton
            batch={batch}
            editing={!!selection}
            side={side}
            multi={lines}
            html={kind === 'html' && !source}
            selectable={!fileOnly}
            active={Boolean(mark)}
            onClick={(rect, keys) => {
              if (fileOnly) return annotating.pick({ x: rect.left + rect.width / 2, y: rect.top, positions: [] })
              if (matchMedia('(max-width:899px)').matches) setSide(false)
              setMark(mark ? undefined : keys ? 'keys' : 'pointer')
            }}
          />
        )}
        {selection && !selection.extendable && <div aria-hidden className="pick-shield" />}
      </div>
    )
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
          original={original}
          file={file}
          files={files}
          pending={draft ? undefined : pending}
          side={side}
          notice={count && !side ? { sender, count, written: arrivals.some((r) => r.written) } : undefined}
          toggle={toggle}
          onToggle={toggleSide}
          onFile={openFile}
          onDiscuss={discuss}
          source={source}
          onSource={(source) => openFile(file, { source })}
        />
        <main className="body">
          {original && stage(original)}
          {stage(view)}
          {original && source && (
            <div className="stage">
              <div className="diff-captions">
                <CompareLabel file={file} view={original} right={view} />
                <CompareLabel file={file} view={view} left={original} />
              </div>
              <Suspense fallback={<div className="empty waiting">正在比较…</div>}>
                <Diff key={file} file={file} left={original} right={view} focus={focus} />
              </Suspense>
            </div>
          )}
        </main>
        <AnimatePresence initial={false}>
          {side && !draft && (
            <Notes
              batch={batch}
              pending={pending}
              results={view.results}
              selected={reveal ? undefined : linked}
              reveal={reveal}
              compare={original?.ref.split('/v')[1]}
              scope={view.scope!}
              versions={view.versions}
              arrivals={view.arrivals!}
              file={file}
              reference={view.ref}
              files={files}
              editor={annotating.inline}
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
