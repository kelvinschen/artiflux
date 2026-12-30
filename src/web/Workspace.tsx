import { AnimatePresence } from 'motion/react'
import { type ComponentProps, lazy, Suspense, useCallback, useMemo, useRef, useState } from 'react'
import { lineFileLimit, type Revision, webFileLimit } from '../core/model.ts'
import { MarkButton } from './annotation/MarkButton.tsx'
import { Notes } from './annotation/Notes.tsx'
import { type Note, numbered } from './annotation/note.ts'
import type { Surface } from './annotation/surface.ts'
import { useAnnotating } from './annotation/useAnnotating.tsx'
import { besideUrl } from './client.ts'
import { format } from './format.ts'
import { Toolbar } from './Toolbar.tsx'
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
export function Workspace({ view, original }: { view: Delivery; original?: Delivery }) {
  const { files, notes, file, source, comment, focus, hash, open } = usePlace(view, original)
  const [side, setSide] = useState(Boolean(comment))
  const [reveal, setReveal] = useState<{ path: string }>()
  const [showPins, setPins] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const annotating = useAnnotating(view.ref, file, side)
  const { mark, setMark, selection, leave } = annotating
  const pending = useMemo(() => numbered(view.pending), [view.pending])
  const kind = format(file)
  const lines = source || kind === 'markdown' || kind === 'data'
  const size = view.files.find((f) => f.path === file)?.size ?? 0
  const fileOnly = kind === 'binary' || size > webFileLimit || (lines && size > lineFileLimit)

  function toggleSide() {
    if (annotating.busy) return
    annotating.settle()
    setReveal(undefined)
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
    if (n.ref !== view.ref && n.ref !== original?.ref) return location.assign(besideUrl(view.ref, n))
    setSide(!matchMedia('(max-width:899px)').matches)
    openFile(n.target ?? file, { note: n, index })
  }
  function stage(revision: Revision, readonly: boolean) {
    const surface: Surface = {
      view: revision,
      file,
      mark: Boolean(mark) && !readonly,
      keys: mark === 'keys' && !readonly,
      readonly,
      focus: focus?.note.ref === revision.ref ? focus : undefined,
      selection: readonly ? undefined : selection,
      pins: showPins
        ? notes.filter(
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
            left={readonly ? undefined : original}
            right={readonly ? view : undefined}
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
            multi={lines}
            html={kind === 'html' && !source}
            selectable={!fileOnly}
            active={Boolean(mark)}
            keys={mark === 'keys'}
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
    <div className="app">
      <Toolbar
        view={view}
        original={original}
        file={file}
        files={files}
        pending={draft ? undefined : pending}
        side={side}
        toggle={toggle}
        onToggle={toggleSide}
        onFile={openFile}
        onDiscuss={discuss}
        source={source}
        onSource={(source) => openFile(file, { source })}
      />
      <main className="body">
        {original && stage(original, true)}
        {stage(view, draft)}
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
            notes={notes}
            pending={pending}
            results={view.results}
            selected={comment}
            reveal={reveal}
            comparing={!!original}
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
  )
}
