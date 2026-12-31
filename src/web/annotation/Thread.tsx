import { useQuery } from '@tanstack/react-query'
import { Check, Copy, MessageSquare, Pencil, RotateCcw, Trash2 } from 'lucide-react'
import { AnimatePresence, useIsPresent } from 'motion/react'
import * as m from 'motion/react-m'
import { type KeyboardEvent, useLayoutEffect, useRef, useState } from 'react'
import type { Action } from '../../core/model.ts'
import { changeNote, copyRef, identity, writeAnnotation } from '../client.ts'
import { Button, expand, notify, Tool } from '../ui/index.tsx'
import { NoteField } from './NoteField.tsx'
import { contextOf, labelOf, type Note, signature, spotLabel } from './note.ts'
import { requestId, useReviewWrite } from './useReviewWrite.ts'
import './Thread.css'

const folded = { opacity: 0, height: 0, paddingBottom: 0, overflow: 'hidden' }

type ThreadRequest = {
  action: Action | 'change' | 'delete'
  message: string
  request_id?: string
}

/** One note with its replies, and everything that can be done about it. */
export function Thread({
  note,
  active,
  badge,
  onFocus,
}: {
  note: Note
  active: boolean
  /** Without a surrounding file group, show the original version and file together. */
  badge?: string
  onFocus: (note: Note, i?: number) => void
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
  function send() {
    // Following up on a resolved thread returns it to the agent's open notes.
    if (editing && (retry || text.trim())) submit(editing === 'reply' && done ? 'reopen' : editing)
  }
  const prefix = text.trim() ? '回复并' : ''
  const labels = {
    reply: '回复',
    change: '保存',
    delete: note.replies.length ? '撤回标注' : '删除标注',
    resolve: `${prefix}标为已解决`,
    reopen: `${prefix}重新打开`,
  }
  useLayoutEffect(() => {
    if (editing) {
      field.current?.focus({ preventScroll: true })
      field.current?.scrollIntoView({ block: 'nearest' })
    } else if (retry && write.isError) retryButton.current?.focus()
  }, [editing, retry, write.isError])
  const p = note.positions[0]
  const path = badge ? undefined : note.target
  const label =
    [path, labelOf(note.positions)].filter(Boolean).join(' · ') || (note.target ? '整个文件' : '整个版本')
  const context = contextOf(note.positions)
  const own = note.author === useQuery(identity).data?.name
  return (
    <m.article
      className="thread"
      data-note={note.id}
      data-active={active || undefined}
      inert={!present}
      data-resolved={done || undefined}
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
            <span className="badge">{badge ?? note.ref.split('/')[1]}</span>
            <span className="sr">{badge && p && note.target}</span>
            <code className="truncate">{label}</code>
          </Button>
          <div className="note-tools">
            {done && (
              <small className="done">
                <Check />
                已解决
              </small>
            )}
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
            <img className="crop" loading="lazy" alt="" src={`/api/screenshots/${ref.split('/')[0]}/${note.id}`} />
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
        <AnimatePresence initial={false}>
          {note.replies.map((r, i) => (
            <m.div
              className="reply"
              key={i}
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              transition={expand}
            >
              <small>
                {r.action !== 'reply' && `${r.action === 'resolve' ? '已解决' : '重新打开'} · `}
                {signature(r)}
              </small>
              {r.text && <p>{r.text}</p>}
            </m.div>
          ))}
        </AnimatePresence>
        {editing && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              send()
            }}
          >
            <NoteField
              save={write}
              onText={setText}
              ref={field}
              rows={2}
              value={text}
              placeholder={editing === 'change' ? '修改意见…' : done ? '回车回复并重新打开…' : '写下回复…'}
              onKeyDown={cancelOnEscape}
            />
          </form>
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
            <Button disabled={write.isPending || !text.trim()} onClick={send}>
              {editing === 'reply' && done ? '追问' : labels[editing]}
            </Button>
          ) : (
            <Button disabled={write.isPending} onClick={() => setEditing('reply')}>
              <MessageSquare />
              回复
            </Button>
          )}
          {!retry && editing !== 'change' && !(done && editing) && (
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
