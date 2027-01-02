import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, Check, ChevronRight, Copy, MessageSquare, Pencil, RotateCcw, Trash2 } from 'lucide-react'
import { AnimatePresence, useIsPresent } from 'motion/react'
import * as m from 'motion/react-m'
import { type KeyboardEvent, useLayoutEffect, useRef, useState } from 'react'
import type { Action } from '../../core/model.ts'
import { changeNote, copyRef, identity, urlFor, writeAnnotation } from '../client.ts'
import { when } from '../format.ts'
import { Button, notify, Tool } from '../ui/index.tsx'
import { expand, space } from '../ui/tokens.ts'
import { Avatar } from './Avatar.tsx'
import { NoteField } from './NoteField.tsx'
import { authorName, contextOf, labelOf, type Note, spotLabel } from './note.ts'
import { requestId, useReviewWrite } from './useReviewWrite.ts'
import './Thread.css'

const folded = { opacity: 0, height: 0, paddingBottom: 0, overflow: 'hidden' }

type ThreadRequest = {
  action: Action | 'change' | 'delete'
  message: string
  request_id?: string
}

const shortTime = new Intl.DateTimeFormat('zh-CN', { timeStyle: 'short' })

function Author({ entry, since }: { entry: Pick<Note, 'author' | 'created_at'>; since?: string }) {
  const { author, created_at } = entry
  const label = authorName(author)
  const at = new Date(created_at)
  const full = when(created_at)
  const sameDay = since && new Date(since).toDateString() === at.toDateString()
  return (
    <>
      <Avatar author={author} />
      <b className="truncate" title={label}>
        {label}
      </b>
      <time dateTime={created_at} title={full}>
        {' '}
        · {sameDay ? shortTime.format(at) : full}
      </time>
    </>
  )
}

type ThreadProps = {
  note: Note
  active: boolean
  badge?: string
  onFocus: (note: Note, i?: number) => void
}

function Reference({ note, badge, active, onFocus }: ThreadProps) {
  const p = note.positions[0]
  const label = labelOf(note.positions) || (note.target ? '整页' : '整个版本')
  const context = contextOf(note.positions)
  const screenshot = p?.type === 'element' ? undefined : note.screenshot
  const quote = !screenshot && note.positions.length === 1 && 'quote' in p && p.type !== 'element' && p.quote
  const excerpts =
    note.positions.length > 1
      ? note.positions.map((spot, i) => (
          <Button
            className="excerpt"
            key={i}
            onClick={() => onFocus(note, i)}
            title={'quote' in spot ? spot.quote : undefined}
          >
            <code className="truncate">{spotLabel(spot)}</code>
            {'quote' in spot && <span className="truncate">{spot.quote}</span>}
          </Button>
        ))
      : []
  return (
    <div className="reference">
      <Button
        className={screenshot ? 'location shot' : 'location'}
        aria-current={active || undefined}
        onClick={() => onFocus(note)}
        title={[note.target, p && 'selector' in p && p.selector, quote].filter(Boolean).join('\n')}
      >
        {badge && <span className="badge">{badge}</span>}
        <span className="sr">定位原文 {note.target}</span>
        <code className="truncate">{label}</code>
        {quote && (
          <span className="quote" aria-hidden="true">
            {quote}
          </span>
        )}
        <ArrowUpRight />
        {screenshot && (
          <span className="preview">
            <img
              className="crop"
              loading="lazy"
              alt="标注截图"
              width={screenshot.width}
              height={screenshot.height}
              src={`/api/screenshots/${note.ref.split('/')[0]}/${note.id}`}
            />
          </span>
        )}
      </Button>
      {excerpts.slice(0, 2)}
      {excerpts.length > 2 && (
        <details>
          <summary>
            <ChevronRight className="disclosure" />
            其余 {excerpts.length - 2} 处
          </summary>
          {excerpts.slice(2)}
        </details>
      )}
      {context && (
        <details>
          <summary>
            <ChevronRight className="disclosure" />
            页面上下文
          </summary>
          <code className="context">{context}</code>
        </details>
      )}
    </div>
  )
}

function Replies({ note }: { note: Note }) {
  // New replies must not fold a conversation that's already being read.
  const [earlier] = useState(() => (note.replies.length > 5 ? note.replies.length - 3 : 0))
  const replies = note.replies.map((r, i) => (
    <m.div
      className="reply"
      key={i}
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      transition={expand}
    >
      <small className="byline">
        <Author entry={r} since={note.created_at} />
        {r.action === 'resolve' && (
          <span className="done">
            <Check />
            已解决
          </span>
        )}
        {r.action === 'reopen' && (
          <span className="reopening">
            <RotateCcw />
            重新打开
          </span>
        )}
      </small>
      {r.text && <p>{r.text}</p>}
    </m.div>
  ))
  return (
    <AnimatePresence initial={false}>
      {earlier > 0 && (
        <details className="earlier" key="earlier">
          <summary>
            <ChevronRight className="disclosure" />
            {earlier} 条较早回复
          </summary>
          {replies.slice(0, earlier)}
        </details>
      )}
      {replies.slice(earlier)}
    </AnimatePresence>
  )
}

/** One note with its replies, and everything that can be done about it. */
export function Thread(props: ThreadProps) {
  const { note, active, onFocus } = props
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
  const own = note.author === useQuery(identity).data?.name
  return (
    <m.article
      className="thread"
      data-note={note.id}
      data-active={active || undefined}
      inert={!present}
      data-resolved={done || undefined}
      initial={!done && folded}
      animate={{ opacity: 1, height: 'auto', paddingBottom: space(12), transitionEnd: { overflow: 'visible' } }}
      exit={folded}
      transition={expand}
    >
      <div className="card">
        <Reference {...props} />
        <div className="original">
          <div className="byline">
            <Author entry={note} />
            <div className="note-tools">
              <Tool label="复制标注链接" onClick={() => copyRef(urlFor(ref), notify, '已复制标注链接')}>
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
          {editing !== 'change' &&
            (note.text ? (
              <Button className="opinion" onClick={() => onFocus(note)}>
                {note.text}
              </Button>
            ) : (
              <small>已撤回</small>
            ))}
        </div>
        <Replies note={note} />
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
