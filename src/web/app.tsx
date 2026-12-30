import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import { ArrowRight } from 'lucide-react'
import { AnimatePresence } from 'motion/react'
import { type CSSProperties, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { lineFileLimit, type Revision, webFileLimit } from '../core/model.ts'
import { Brand } from './Brand.tsx'
import { Composer } from './Composer.tsx'
import {
  besideUrl,
  errorMessage,
  identity,
  latest,
  queries,
  recent,
  revision,
  signedOut,
  signOut,
  urlFor,
} from './client.ts'
import { Notes } from './Notes.tsx'
import { Remark } from './Remark.tsx'
import { type Editor, extendPick, format, hasSource, type Note, numbered, type Surface, when } from './review.ts'
import { SignIn } from './SignIn.tsx'
import { Toolbar } from './Toolbar.tsx'
import { Button, MarkButton, notify, Receipt, UIProvider } from './ui/index.tsx'
import { VersionMenu } from './Versions.tsx'
import { Viewer } from './viewers/Viewer.tsx'
import './app.css'

const Diff = lazy(() => import('./viewers/Diff.tsx'))
const params = new URLSearchParams(location.search)
const [, route, id, ver] = location.pathname.split('/')
const draft = route === 'preview'
const target = draft ? `draft-${id}` : ver ? `${id}@${ver}` : id
const base = !draft && params.get('base')

function RecentList() {
  const { data, error } = useQuery(recent)
  const me = useQuery(identity).data
  return (
    <main className="recent">
      <div className="between">
        <Brand />
        {me?.shared && (
          <div className="account">
            {me.name}
            <Button
              className="icon"
              onClick={() =>
                signOut().then(
                  () => location.reload(),
                  (error) => notify(errorMessage(error)),
                )
              }
            >
              退出
            </Button>
          </div>
        )}
      </div>
      <h1>最近交付</h1>
      {error && <p role="alert">{errorMessage(error)}</p>}
      {!!data?.artifacts.length && (
        <ul className="deliveries">
          {data.artifacts.map((item, i) => (
            <li key={item.id} style={{ '--i': Math.min(i, 10) } as CSSProperties}>
              <a className="recent-item" href={urlFor(item.latest_ref)}>
                <strong className="truncate" title={item.name}>
                  {item.name}
                </strong>
                <ArrowRight className="go" />
                <span className="message truncate">{item.message}</span>
                <span className="recent-state">
                  {item.open_annotations > 0 && <b>{item.open_annotations} 条未解决</b>}
                  <span>{item.author}</span>
                  <span>{when(item.created_at)}</span>
                  <code>{item.latest_ref}</code>
                </span>
                {item.working_directory && (
                  <span className="path truncate" dir="rtl" title={item.working_directory}>
                    <bdi dir="ltr">{item.working_directory}</bdi>
                  </span>
                )}
              </a>
            </li>
          ))}
        </ul>
      )}
      {data?.artifacts.length === 0 && (
        <p className="deliveries empty">
          还没有交付。让 Agent 执行 <code>artiflux deliver 目录</code>，第一版就会出现在这里。
        </p>
      )}
    </main>
  )
}

function CompareLabel({
  view,
  file,
  left,
  right,
}: {
  view: Revision
  file: string
  left?: Revision
  right?: Revision
}) {
  return (
    <div className="compare-label">
      <VersionMenu view={view} file={file} left={left} right={right} />
    </div>
  )
}

function Workspace() {
  const current = useQuery(revision(target))
  const head = useQuery({ ...latest(id), enabled: !draft })
  useEffect(() => {
    if (
      head.data?.commit &&
      current.data &&
      head.dataUpdatedAt > current.dataUpdatedAt &&
      (head.data.commit !== current.data.versions.at(-1)?.commit || head.data.feedback !== current.data.feedback)
    )
      void queries.invalidateQueries({ queryKey: ['review'] })
  }, [head.dataUpdatedAt, current.dataUpdatedAt])
  const comparison = useQuery(revision(base ? `${id}@${base}` : '', true))
  const view = current.data,
    original = comparison.data
  const [selection, setSelection] = useState({ params, index: 0, hash: '' })
  const [side, setSide] = useState(Boolean(params.get('comment')))
  const [reveal, setReveal] = useState<{ path: string }>()
  const toggle = useRef<HTMLButtonElement>(null)
  const [mark, setMark] = useState<'pointer' | 'keys'>()
  const [showPins, setPins] = useState(false)
  const [composer, setComposer] = useState<Editor & { closing?: boolean }>()
  const editor = composer?.closing ? undefined : composer
  const [receipt, setReceipt] = useState<DOMRect>()
  const comment = selection.params.get('comment')
  const files = useMemo(() => new Set(view?.files.map((f) => f.path)), [view?.files])
  const notes = useMemo(
    () => [...numbered(view?.annotations), ...numbered(original?.annotations)],
    [view?.annotations, original?.annotations],
  )
  const pending = useMemo(() => numbered(view?.pending), [view?.pending])
  const linked = notes.find((n) => n.id === comment)
  const focus = useMemo(
    () => (linked ? { note: linked, spot: linked.positions[selection.index] } : undefined),
    // A refreshed thread still points at the same immutable position.
    [linked?.id, selection],
  )
  const requested = linked?.target || selection.params.get('file')
  const file =
    requested && (files.has(requested) || original?.files.some((f) => f.path === requested))
      ? requested
      : view?.entry || ''
  const kind = format(file)
  const source =
    kind === 'text' || ((selection.params.has('source') || focus?.spot?.type === 'source') && hasSource(file))
  const size = view?.files.find((f) => f.path === file)?.size ?? 0
  const fileOnly =
    kind === 'binary' ||
    size > webFileLimit ||
    ((source || kind === 'markdown' || kind === 'data') && size > lineFileLimit)
  const inline = composer?.kind === 'note' && side
  const picked = editor?.kind === 'note' ? editor : undefined
  const multi = source || kind === 'markdown' || kind === 'data'

  useEffect(() => {
    if (!view) return
    if (!draft && !ver)
      location.replace(urlFor(view.ref, selection.params.get('file') ?? undefined, comment ?? undefined))
    document.title = `${view.name} · Artiflux`
  }, [view, selection, comment])
  useEffect(() => {
    if (current.isRefetchError) notify(errorMessage(current.error))
  }, [current.isRefetchError, current.error])

  function begin(next?: Editor) {
    setReceipt(undefined)
    setComposer(next)
  }
  function finish(rect?: DOMRect) {
    if (editor?.kind === 'result') {
      if (!rect) editor.answer(false)
      else notify('已提交页面结果')
    } else if (rect) setReceipt(rect)
    setComposer(undefined)
  }
  useEffect(() => {
    if (editor || !mark) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !e.defaultPrevented && !e.isComposing) setMark(undefined)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editor, mark])
  function toggleSide() {
    if (editor) return
    setComposer(undefined)
    setReveal(undefined)
    setSide(!side)
  }
  const selectFile = useCallback(
    (path: string, hash = '', note?: Note, index = 0, code = false) => {
      if (!files.has(path) && !original?.files.some((f) => f.path === path))
        return notify('本次交付里找不到该文件')
      setMark(undefined)
      setComposer(undefined)
      const url = new URL(location.href)
      url.searchParams.set('file', path)
      if (note) url.searchParams.set('comment', note.id)
      else url.searchParams.delete('comment')
      if (original && (note ? note.ref === original.ref : !files.has(path))) url.searchParams.set('side', 'base')
      else url.searchParams.delete('side')
      if (code || note?.positions[index]?.type === 'source') url.searchParams.set('source', '1')
      else url.searchParams.delete('source')
      history.replaceState(null, '', url)
      setSelection({ params: url.searchParams, index, hash })
    },
    [files, original?.files, original?.ref],
  )
  const discuss = useCallback(
    (path: string) => {
      if (path !== file && !path.endsWith('/')) selectFile(path)
      setMark(undefined)
      setComposer(undefined)
      setSide(true)
      setReveal({ path })
    },
    [file, selectFile],
  )
  const last = useRef<{ id: string; file: string; source: boolean }>(undefined)
  useEffect(() => {
    if (!view || (base && !original)) return
    if (comment && !linked) {
      if (last.current?.id === comment) selectFile(last.current.file, '', undefined, 0, last.current.source)
      else notify('找不到这条标注')
    }
    last.current = linked ? { id: linked.id, file, source } : undefined
  }, [comment, !!view, !!original, linked?.id, file, source, selectFile])
  function focusNote(n: Note, i = 0) {
    if (n.ref !== view?.ref && n.ref !== original?.ref) return location.assign(besideUrl(view!.ref, n))
    setSide(!matchMedia('(max-width:899px)').matches)
    selectFile(n.target ?? file, '', n, i)
  }
  if (!view || (base && !original) || (!draft && !ver)) {
    const error = current.error ?? comparison.error
    if (error)
      return (
        <main className="recent">
          <Brand />
          <h1>无法打开这次交付</h1>
          <p role="alert">{errorMessage(error)}</p>
        </main>
      )
    // The same frame as the loaded window, so nothing jumps when the content arrives.
    return (
      <div className="app" key="loading">
        <main className="body">
          <p className="empty waiting">加载中…</p>
        </main>
      </div>
    )
  }
  const editorNode = composer && (
    <Composer
      editor={composer}
      reference={view.ref}
      file={file}
      inline={inline}
      closing={composer.closing}
      onCancel={() => setComposer({ ...composer, closing: true })}
      onFinish={finish}
    />
  )
  function stage(revision: Revision, readonly: boolean) {
    const surface: Surface = {
      view: revision,
      file,
      mark: Boolean(mark) && !readonly,
      keys: mark === 'keys' && !readonly,
      readonly,
      focus: focus?.note.ref === revision.ref ? focus : undefined,
      selection: readonly ? undefined : picked,
      pins: showPins
        ? notes.filter(
            (n) => n.target === file && n.ref === revision.ref && (n.positions[0]?.type === 'source') === source,
          )
        : [],
      onPick: (pick, extend) => begin(extendPick(picked, pick, extend)),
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
          hash={selection.hash}
          onFile={selectFile}
          onEditor={(next) => {
            if (!editor) begin(next)
            else if (next.kind === 'result') next.answer(false)
          }}
        />
        {!readonly && !(original && source) && files.has(file) && (
          <MarkButton
            multi={multi}
            html={kind === 'html' && !source}
            selectable={!fileOnly}
            active={Boolean(mark)}
            keys={mark === 'keys'}
            onClick={(rect, keys) => {
              if (fileOnly)
                return begin({ kind: 'note', x: rect.left + rect.width / 2, y: rect.top, positions: [] })
              if (matchMedia('(max-width:899px)').matches) setSide(false)
              setMark(mark ? undefined : keys ? 'keys' : 'pointer')
            }}
          />
        )}
        {picked && !multi && <div aria-hidden className="pick-shield" />}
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
        onFile={selectFile}
        onDiscuss={discuss}
        source={source}
        onSource={(enabled) => selectFile(file, '', undefined, 0, enabled)}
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
            selected={comment ?? undefined}
            reveal={reveal}
            comparing={!!original}
            file={file}
            remark={(whole, onSaved) => (
              <Remark
                reference={view.ref}
                file={!whole && files.has(file) ? file : undefined}
                hidden={inline}
                onSaved={onSaved}
              />
            )}
            editor={inline ? editorNode : null}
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
      {!inline && editorNode}
      {receipt && !editor && <Receipt from={receipt} onDone={() => setReceipt(undefined)} />}
    </div>
  )
}

function App() {
  const me = useQuery(identity)
  const locked = signedOut(me.error)
  if (!me.data && !locked) return me.error && <p className="empty">{errorMessage(me.error)}</p>
  return (
    <>
      {/* A session that ends must not take a half-written note with it. */}
      {me.data && <div inert={locked}>{id ? <Workspace /> : <RecentList />}</div>}
      {locked && <SignIn />}
    </>
  )
}

// A session can end while a window stays open.
queries.getQueryCache().subscribe(({ query }) => {
  if (query.queryKey[0] !== identity.queryKey[0] && signedOut(query.state.error))
    void queries.invalidateQueries({ queryKey: identity.queryKey })
})

createRoot(document.getElementById('app')!).render(
  <QueryClientProvider client={queries}>
    <UIProvider>
      <App />
    </UIProvider>
  </QueryClientProvider>,
)
