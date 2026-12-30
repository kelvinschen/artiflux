import { useQuery } from '@tanstack/react-query'
import {
  Check,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  MessageSquare,
  MessageSquareDashed,
  PanelRightClose,
  Pencil,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { AnimatePresence, useIsPresent } from 'motion/react'
import * as m from 'motion/react-m'
import { type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Action, PageResult } from '../core/model.ts'
import { changeNote, copyRef, identity, requestId, useReviewWrite, writeAnnotation } from './client.ts'
import { Resize } from './Resize.tsx'
import { contextOf, type Note, signature, spotLabel } from './review.ts'
import { Button, expand, notify, Tabs, Tool } from './ui/index.tsx'

interface Props {
  notes: Note[]
  pending: Note[]
  results?: PageResult[]
  file: string
  comparing: boolean
  selected?: string
  /** A file, or a folder ending with a slash, whose open notes to show. */
  reveal?: { path: string }
  showPins: boolean
  editor?: ReactNode
  /** The field for a remark on the current file, or on the whole version. */
  remark: (whole: boolean, onSaved: (id: string) => void) => ReactNode
  onPins: () => void
  onClose: () => void
  onFocus: (note: Note, i?: number) => void
}

const hidden = { opacity: 0, x: 18 }
const folded = { opacity: 0, height: 0, paddingBottom: 0, overflow: 'hidden' }

type ThreadRequest = {
  action: Action | 'change' | 'delete'
  message: string
  request_id?: string
}

function Thread({
  note,
  active,
  badge,
  onFocus,
}: {
  note: Note
  active: boolean
  badge: ReactNode
  onFocus: Props['onFocus']
}) {
  const present = useIsPresent()
  const [editing, setEditing] = useState<'reply' | 'change'>()
  const [text, setText] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  const retryButton = useRef<HTMLButtonElement>(null)
  const ref = note.note_ref
  const done = note.status === 'resolved'
  const write = useReviewWrite(async ({ action, message, request_id }: ThreadRequest) => {
    if (action === 'change' || action === 'delete')
      return changeNote({ ref, message: action === 'change' ? message : null })
    return writeAnnotation({
      ref,
      action: action === 'reply' ? undefined : action,
      message: message || undefined,
      request_id,
    })
  })
  const { retry } = write
  function finish() {
    setText('')
    setEditing(undefined)
  }
  function cancel() {
    write.cancel()
    finish()
  }
  function cancelOnEscape(e: KeyboardEvent) {
    if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
    e.preventDefault()
    if (!write.isPending) cancel()
  }
  function submit(action: ThreadRequest['action']) {
    if (write.isPending) return
    write.mutate(
      retry ?? {
        action,
        message: text.trim(),
        request_id: action === 'change' || action === 'delete' ? undefined : requestId(),
      },
      { onSuccess: finish },
    )
  }
  const statusAction = done ? 'reopen' : 'resolve'
  const prefix = text.trim() ? '回复并' : ''
  const labels = {
    reply: '回复',
    change: '保存',
    delete: note.replies.length ? '撤回标注' : '删除标注',
    resolve: `${prefix}标为已解决`,
    reopen: `${prefix}重新打开`,
  }
  useLayoutEffect(() => {
    if (editing) field.current?.focus()
    else if (retry && write.isError) retryButton.current?.focus()
  }, [editing, retry, write.isError])
  const p = note.positions[0]
  const label = p ? spotLabel(p) : note.target ? '整个文件' : '整个版本'
  const context = contextOf(note.positions)
  const own = note.author === useQuery(identity).data?.name
  return (
    <m.article
      className="thread"
      data-note={note.id}
      data-active={active || undefined}
      inert={!present}
      // Handled notes arrive inside a folded section, where nothing would play.
      initial={!done && folded}
      animate={{ opacity: 1, height: 'auto', paddingBottom: 12, transitionEnd: { overflow: 'visible' } }}
      exit={folded}
      transition={expand}
    >
      <div className="card">
        <div className="between">
          <Button
            className="location"
            aria-current={active || undefined}
            onClick={() => onFocus(note)}
            title={[note.target, p && 'selector' in p && p.selector].filter(Boolean).join('\n')}
          >
            <span className="badge">{badge}</span>
            <span className="sr">{p && note.target}</span>
            <code className="truncate">
              {note.positions.length > 1 ? `${note.positions.length} 处选区` : label}
            </code>
          </Button>
          <div className="note-tools">
            <Tool label="复制标注引用" onClick={() => copyRef(ref, notify)}>
              <Copy />
            </Tool>
            {!retry && own && !note.replies.length && (
              <Tool
                label="修改标注"
                disabled={write.isPending}
                onClick={() => {
                  setText(note.text)
                  setEditing('change')
                }}
              >
                <Pencil />
              </Tool>
            )}
            {!retry && own && note.text && (
              <Tool label={labels.delete} disabled={write.isPending} onClick={() => submit('delete')}>
                <Trash2 />
              </Tool>
            )}
          </div>
        </div>
        {note.positions.map(
          (s, i) =>
            'quote' in s &&
            s.quote && (
              <Button className="excerpt" key={i} onClick={() => onFocus(note, i)} title={s.quote}>
                {note.positions.length > 1 && <code>{spotLabel(s)}</code>}
                <span>{s.quote}</span>
              </Button>
            ),
        )}
        {note.screenshot && (
          <Button className="shot" aria-label="定位框选截图" onClick={() => onFocus(note)}>
            <img className="crop" loading="lazy" alt="" src={`/api/screenshots/${note.id}`} />
          </Button>
        )}
        {context && (
          <code className="context truncate" title={context}>
            {context}
          </code>
        )}
        {editing !== 'change' &&
          (note.text ? (
            <Button className="opinion" onClick={() => onFocus(note)}>
              {note.text}
            </Button>
          ) : (
            <small>已撤回</small>
          ))}
        <small className="signature">{signature(note)}</small>
        {note.replies.map((r, i) => (
          <div className="reply" key={i}>
            <small>
              {r.action !== 'reply' && `${r.action === 'resolve' ? '已解决' : '重新打开'} · `}
              {signature(r)}
            </small>
            {r.text && <p>{r.text}</p>}
          </div>
        ))}
        {editing && (
          <textarea
            ref={field}
            rows={2}
            readOnly={write.locked}
            value={text}
            placeholder={editing === 'change' ? '修改意见…' : done ? '回车回复并重新打开…' : '写下回复…'}
            onChange={(e) => {
              setText(e.target.value)
              if (write.isError) write.reset()
            }}
            onKeyDown={(e) => {
              cancelOnEscape(e)
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                // A reply to a handled note usually disputes it. Reopen, or the agent would never see it.
                if (retry || text.trim()) submit(editing === 'reply' && done ? 'reopen' : editing)
              }
            }}
          />
        )}
        {write.warning && <p role="alert">{write.warning}</p>}
        <div className="actions">
          {(editing || retry) && (
            <Button disabled={write.isPending} onKeyDown={cancelOnEscape} onClick={cancel}>
              取消
            </Button>
          )}
          {retry ? (
            <Button
              ref={retryButton}
              disabled={write.isPending}
              className="accent"
              onKeyDown={cancelOnEscape}
              onClick={() => submit(retry.action)}
            >
              重试{retry.action === 'reopen' || retry.action === 'resolve' ? ' · ' : ''}
              {labels[retry.action]}
            </Button>
          ) : editing ? (
            <Button disabled={write.isPending || !text.trim()} onClick={() => submit(editing)}>
              {labels[editing]}
            </Button>
          ) : (
            <Button disabled={write.isPending} onClick={() => setEditing('reply')}>
              <MessageSquare />
              回复
            </Button>
          )}
          {!retry && editing !== 'change' && (
            <Button
              disabled={write.isPending}
              className={done ? '' : 'accent'}
              onClick={() => submit(statusAction)}
            >
              {done ? <RotateCcw /> : <Check />}
              {labels[statusAction]}
            </Button>
          )}
        </div>
      </div>
    </m.article>
  )
}

const open = (notes: Note[]) => notes.filter((n) => n.status === 'open')

/** Unfold at once, since what follows scrolls to a place inside. */
function unfold(group: HTMLDetailsElement) {
  group.style.setProperty('--expand', '0ms')
  group.open = true
  group.offsetHeight // Applies the style while nothing animates.
  group.style.removeProperty('--expand')
}

/** Keep a title that stuck to the top in view while its group folds beneath it. */
function hold(group: HTMLDetailsElement) {
  if (group.open) return
  group.firstElementChild!.scrollIntoView({ block: 'nearest' })
  if (getComputedStyle(group, '::details-content').contentVisibility === 'visible')
    requestAnimationFrame(() => hold(group))
}

export function Notes({
  notes,
  pending,
  results,
  file,
  comparing,
  selected,
  reveal,
  showPins,
  editor,
  remark,
  onPins,
  onClose,
  onFocus,
}: Props) {
  const [whole, setWhole] = useState(false)
  const panel = useRef<HTMLElement>(null)
  const present = useIsPresent()
  // What earlier deliveries left open still concerns this one.
  const all = [...notes, ...pending.filter((p) => !notes.some((n) => n.id === p.id))]
  const here = all.filter((n) => n.target === file)
  const groups = [...Map.groupBy(all, (n) => n.target ?? '')].sort(([a], [b]) => a.localeCompare(b))
  const shownResults = results?.filter((r) => whole || r.target === file)
  const [sent, setSent] = useState<string>()
  useEffect(() => {
    if (editor) setWhole(false)
  }, [Boolean(editor)])
  /** Bring a note into view, with the other files if it is not about this one. */
  function lead(id?: string) {
    if (!id || editor) return
    if (!whole && !here.some((n) => n.id === id) && all.some((n) => n.id === id)) return setWhole(true)
    const node = panel.current!.querySelector(`[data-note="${CSS.escape(id)}"]`)
    if (!node) return
    for (let group = node.closest('details'); group; group = group.parentElement?.closest('details') ?? null)
      unfold(group)
    node.scrollIntoView({ block: 'nearest' })
  }
  useLayoutEffect(() => lead(selected), [selected, whole, Boolean(editor)])
  useLayoutEffect(() => lead(sent), [sent, whole])
  useLayoutEffect(() => {
    if (reveal) setWhole(reveal.path.endsWith('/'))
  }, [reveal])
  useLayoutEffect(() => {
    if (!reveal || !whole) return
    const groups = panel.current!.querySelectorAll<HTMLDetailsElement>(
      `.note-group:has(> summary[title^="${CSS.escape(reveal.path)}"])`,
    )
    groups.forEach(unfold)
    groups[0]?.scrollIntoView({ block: 'start' })
  }, [reveal, whole])
  function show(n: Note) {
    const version = `#${n.ref.split('@')[1]}`
    return (
      <Thread
        key={n.id}
        note={n}
        active={n.id === selected}
        badge={!notes.includes(n) ? `来自 ${version}` : comparing ? version : n.number}
        onFocus={onFocus}
      />
    )
  }
  function cards(items: Note[]) {
    const closed = items.filter((n) => n.status === 'resolved')
    return (
      <>
        <AnimatePresence initial={false}>{open(items).map(show)}</AnimatePresence>
        {!!closed.length && (
          <details className="closed">
            <summary>
              <ChevronRight className="disclosure" />
              已解决 · {closed.length}
            </summary>
            {closed.map(show)}
          </details>
        )}
      </>
    )
  }
  return (
    <m.aside
      ref={panel}
      className="notes"
      aria-label="标注"
      inert={!present}
      initial={hidden}
      animate={{ opacity: 1, x: 0 }}
      exit={hidden}
    >
      <Tabs.Root className="scope" value={whole ? 'all' : 'file'} onValueChange={(v) => setWhole(v === 'all')}>
        <Resize label="调整标注栏宽度" name="--notes-width" edge="left" min={280} share={0.45} />
        <div className="between notes-head">
          <Tabs.List className="switch" aria-label="标注范围">
            <Tabs.Tab value="file">当前文件 {open(here).length}</Tabs.Tab>
            <Tabs.Tab value="all" disabled={Boolean(editor)}>
              全部文件 {open(all).length}
            </Tabs.Tab>
            <Tabs.Indicator className="switch-indicator" />
          </Tabs.List>
          <div className="tools">
            <Tool label={showPins ? '隐藏标记' : '显示标记'} onClick={onPins} aria-pressed={showPins}>
              {showPins ? <Eye /> : <EyeOff />}
            </Tool>
            <Tool label="收起标注" onClick={onClose}>
              <PanelRightClose />
            </Tool>
          </div>
        </div>
        <Tabs.Panel className="discussion" key={String(whole)} value={whole ? 'all' : 'file'}>
          {editor}
          {!editor && !(whole ? all : here).length && (
            <div className="empty">
              <MessageSquareDashed />
              {whole ? '还没有标注' : '这个文件还没有标注'}
              <small className="tip">按 A 或点画面下方的按钮选中内容，也可以在下面直接写</small>
              {!whole && !!open(all).length && (
                <Button className="elsewhere" onClick={() => setWhole(true)}>
                  查看全部文件的 {open(all).length} 条
                </Button>
              )}
            </div>
          )}
          {whole
            ? groups.map(([path, items]) => (
                <details className="note-group" key={path} open onToggle={(e) => hold(e.currentTarget)}>
                  <summary title={path || '整个版本'}>
                    <ChevronRight className="disclosure" />
                    <span className="truncate">{path || '整个版本'}</span>
                    <small>{open(items).length || ''}</small>
                  </summary>
                  {cards(items)}
                </details>
              ))
            : cards(here)}
          {!!shownResults?.length && (
            <section className="results">
              <h3>页面结果</h3>
              {shownResults.map((r) => (
                <details key={r.id}>
                  <summary>
                    <ChevronRight className="disclosure" />
                    {r.key} · {r.target}
                  </summary>
                  <small className="signature">{signature(r)}</small>
                  <pre>{JSON.stringify(r.payload, null, 2)}</pre>
                </details>
              ))}
            </section>
          )}
        </Tabs.Panel>
        {remark(whole, setSent)}
      </Tabs.Root>
    </m.aside>
  )
}
