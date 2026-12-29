import { useQuery } from '@tanstack/react-query'
import {
  Check,
  ChevronRight,
  Copy,
  CornerDownRight,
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
import { contextOf, type Note, signature, spotLabel } from './review.ts'
import { Button, expand, notify, Tabs, Tool } from './ui/index.tsx'

interface Props {
  notes: Note[]
  pending: Note[]
  results?: PageResult[]
  file: string
  comparing: boolean
  selected?: string
  showPins: boolean
  editor?: ReactNode
  onPins: () => void
  onClose: () => void
  onFocus: (note: Note, i?: number) => void
}

const hidden = { opacity: 0, x: 18 }
const folded = { opacity: 0, height: 0, overflow: 'hidden' }

type ThreadRequest = {
  action: Action | 'change' | 'delete'
  message: string
  request_id?: string
}

function Thread({
  note,
  active,
  version,
  onFocus,
}: {
  note: Note
  active: boolean
  version: boolean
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
    resolve: `${prefix}标为已处理`,
    reopen: `${prefix}重新打开`,
  }
  useLayoutEffect(() => {
    if (editing) field.current?.focus()
    else if (retry && write.isError) retryButton.current?.focus()
  }, [editing, retry, write.isError])
  const p = note.positions[0]
  const label = p ? spotLabel(p) : (note.target ?? '整版')
  const context = contextOf(note.positions)
  const own = note.author === useQuery(identity).data?.name
  return (
    <m.article
      className="thread"
      data-note={note.id}
      data-active={active || undefined}
      inert={!present}
      initial={folded}
      animate={{ opacity: 1, height: 'auto', transitionEnd: { overflow: 'visible' } }}
      exit={folded}
      transition={expand}
    >
      <div className="between">
        <Button
          className="location"
          aria-current={active || undefined}
          onClick={() => onFocus(note)}
          title={[note.target, p && 'selector' in p && p.selector].filter(Boolean).join('\n')}
        >
          <span className="badge">{version ? `#${note.ref.split('@')[1]}` : note.number}</span>
          <span className="sr">{p && note.target}</span>
          <code className="truncate">{note.positions.length > 1 ? `${note.positions.length} 处选区` : label}</code>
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
          <CornerDownRight />
          <div>
            <small>
              {r.action !== 'reply' && `${r.action === 'resolve' ? '已处理' : '重新打开'} · `}
              {signature(r)}
            </small>
            {r.text && <p>{r.text}</p>}
          </div>
        </div>
      ))}
      {editing && (
        <textarea
          ref={field}
          rows={2}
          readOnly={write.locked}
          value={text}
          placeholder={editing === 'change' ? '修改意见…' : done ? '回车回复并重新打开…' : '回复或附上处理说明…'}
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
          <Button disabled={write.isPending} className={done ? '' : 'accent'} onClick={() => submit(statusAction)}>
            {done ? <RotateCcw /> : <Check />}
            {labels[statusAction]}
          </Button>
        )}
      </div>
    </m.article>
  )
}

export function Notes({
  notes,
  pending,
  results,
  file,
  comparing,
  selected,
  showPins,
  editor,
  onPins,
  onClose,
  onFocus,
}: Props) {
  // A new delivery starts without notes. Lead with what is still open from earlier ones.
  const [across, setAcross] = useState(!editor && !selected && !notes.length && pending.length > 0)
  const panel = useRef<HTMLElement>(null)
  const present = useIsPresent()
  const data = across ? pending : notes
  const groups = new Map<string, Note[]>()
  for (const note of data) {
    const path = note.target ?? '整版'
    const group = groups.get(path)
    if (group) group.push(note)
    else groups.set(path, [note])
  }
  if (editor && !groups.has(file)) groups.set(file, [])
  useEffect(() => {
    if (editor) setAcross(false)
  }, [Boolean(editor)])
  useLayoutEffect(() => {
    if (!selected || editor) return
    const node = panel.current?.querySelector(`[data-note="${CSS.escape(selected)}"]`)
    if (!node) return
    for (let group = node.closest('details'); group; group = group.parentElement?.closest('details') ?? null)
      group.open = true
    node.scrollIntoView({ block: 'nearest' })
  }, [selected, across, Boolean(editor)])
  const show = (n: Note) => (
    <Thread key={n.id} note={n} active={n.id === selected} version={across || comparing} onFocus={onFocus} />
  )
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
      <Tabs.Root
        className="scope"
        value={across ? 'pending' : 'version'}
        onValueChange={(v) => setAcross(v === 'pending')}
      >
        <div className="between notes-head">
          <Tabs.List className="switch" aria-label="标注范围">
            <Tabs.Tab value="version">
              {comparing ? '两版' : '本版'} {notes.length}
            </Tabs.Tab>
            <Tabs.Tab value="pending" disabled={Boolean(editor)}>
              全部待处理 {pending.length}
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
        <Tabs.Panel className="discussion" value={across ? 'pending' : 'version'}>
          {!groups.size && (
            <div className="empty">
              <MessageSquareDashed />
              {across ? '所有版本都没有待处理的标注' : '本版没有待处理的标注'}
              {!across && <small className="tip">点画面下方的标注按钮或按 A，再选中要评的内容</small>}
            </div>
          )}
          {[...groups]
            .sort(([a], [b]) => Number(b === file) - Number(a === file))
            .map(([name, items]) => {
              const closed = items.filter((n) => n.status === 'resolved')
              return (
                <details
                  className="note-group"
                  key={name}
                  open={across || name === file || !groups.has(file) || items.some((n) => n.id === selected)}
                >
                  <summary title={name}>
                    <ChevronRight className="disclosure" />
                    <span className="truncate">{name}</span>
                    <small>{items.length}</small>
                  </summary>
                  {name === file && !across && editor}
                  <AnimatePresence initial={false}>
                    {items.filter((n) => n.status === 'open').map(show)}
                  </AnimatePresence>
                  {!!closed.length && (
                    <details>
                      <summary>
                        <ChevronRight className="disclosure" />
                        已处理 · {closed.length}
                      </summary>
                      {closed.map(show)}
                    </details>
                  )}
                </details>
              )
            })}
          {!across && !!results?.length && (
            <section className="results">
              <h3>页面结果</h3>
              {results.map((r) => (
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
      </Tabs.Root>
    </m.aside>
  )
}
