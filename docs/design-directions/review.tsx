import { Button } from '@base-ui/react/button'
import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import {
  Check,
  ArrowUpRight,
  CornerDownLeft,
  RotateCcw,
  Copy,
  MessageSquarePlus,
  Eye,
  EyeOff,
  CircleCheck,
  ArrowUp,
  ChevronRight,
  PanelRightClose,
  PencilLine,
  MessageSquare,
  X,
  CornerDownRight,
} from 'lucide-react'
import { type Item, type Theme, files, refFor, position } from './data'
import { Dismiss, Modal, Tool, ViewSwitch, fade, Picker, Pick } from './parts'

export type Anchor = { x: number; y: number; above: number; below: number; target: string; quote: string }

export function Composer({
  anchor,
  submit,
  cancel,
}: {
  anchor: Anchor
  submit: (v: string) => void
  cancel: () => void
}) {
  const [text, setText] = useState('')
  const top = anchor.below + 242 < innerHeight ? anchor.below + 14 : anchor.above - 239
  const left = Math.max(12, Math.min(anchor.x - 36, innerWidth - 350))
  return (
    <Modal
      label="添加标注"
      onCancel={cancel}
      className="editor"
      style={{ position: 'fixed', inset: 'auto', top: Math.max(12, Math.min(innerHeight - 248, top)), left }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (text.trim()) submit(text.trim())
        }}
      >
        <div className="anchor-label">
          <MessageSquarePlus />
          <code>{anchor.target}</code>
          <span className="grow" />
          <Dismiss type="button" aria-label="取消" className="close-mini">
            <X />
          </Dismiss>
        </div>
        {anchor.quote && <blockquote>{anchor.quote}</blockquote>}
        <textarea
          rows={3}
          placeholder="写下你的意见…"
          aria-label="标注意见"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              e.currentTarget.form?.requestSubmit()
            }
          }}
        />
        <div className="editor-footer">
          <span>
            <kbd>Esc</kbd> 取消
          </span>
          <Button type="submit" className="primary press" disabled={!text.trim()}>
            完成 <CornerDownLeft />
          </Button>
        </div>
      </form>
    </Modal>
  )
}

interface BarProps {
  skin: Theme
  file: number
  source: boolean
  toggleSource: () => void
  marking: boolean
  mark: (next: boolean) => void
}
export function MarkTools({ skin, file, source, toggleSource, marking, mark }: BarProps) {
  const studio = skin === 'studio'
  const [hover, show] = useState(false)
  const [suppressed, suppress] = useState(false)
  const expanded = skin === 'proof' || skin === 'porcelain' || studio || marking || (hover && !suppressed)
  useLayoutEffect(() => {
    if (!marking) suppress(true)
  }, [marking])
  const Icon = skin === 'proof' ? PencilLine : marking ? X : MessageSquarePlus
  return (
    <div className="mark-area">
      <div className="mark-tools">
        {studio && file < 2 && (
          <>
            <ViewSwitch source={source} toggle={toggleSource} />
            <span className="divider" />
          </>
        )}
        <Button
          className="mark-button press"
          aria-pressed={marking}
          onMouseEnter={() => {
            suppress(false)
            show(true)
          }}
          onMouseLeave={() => show(false)}
          onFocus={(e) => {
            if (e.target.matches(':focus-visible')) {
              show(true)
              suppress(false)
            }
          }}
          onBlur={() => show(false)}
          aria-label={marking ? '退出标注' : '标注'}
          onClick={() => mark(!marking)}
        >
          <AnimatePresence initial={false} mode="popLayout">
            <m.span
              className="tool-glyph"
              key={String(marking)}
              initial={{ opacity: 0, rotate: -12, scale: 0.76 }}
              animate={{ opacity: 1, rotate: 0, scale: 1 }}
              exit={{ opacity: 0, rotate: 8, scale: 0.8 }}
            >
              <Icon />
            </m.span>
          </AnimatePresence>
          {skin === 'light' ? (
            <span aria-hidden="true" className="mark-label" data-expanded={expanded}>
              <span>
                标注<em>中</em>
              </span>
              <kbd>
                <i>A</i>
                <i>Esc</i>
              </kbd>
            </span>
          ) : (
            <m.span
              className="mark-label"
              initial={false}
              animate={{ opacity: expanded ? 1 : 0, width: expanded ? 'auto' : 0 }}
            >
              <span>{marking ? '标注中' : '标注'}</span>
              {(marking || skin === 'porcelain') && <kbd>{marking ? 'Esc' : 'A'}</kbd>}
            </m.span>
          )}
        </Button>
      </div>
    </div>
  )
}

interface NotesProps {
  skin: Theme
  all: Item[]
  version: number
  file: number
  active?: number
  scope: 'here' | 'open'
  setScope: (s: 'here' | 'open') => void
  close: () => void
  focus: (n: Item) => void
  copy: (text: string) => void
  update: (n: Item) => void
  eye: boolean
  toggleEye: () => void
  hover: (note?: Item) => void
}

function Thread({ n, p }: { n: Item; p: NotesProps }) {
  const [reply, edit] = useState(false)
  const [value, setValue] = useState('')
  const focused = n.id === p.active
  const id = position(n, p.all),
    paper = p.skin === 'proof'
  const thread = useRef<HTMLElement>(null)
  useEffect(() => {
    if (focused) thread.current?.scrollIntoView({ block: 'nearest' })
  }, [focused])
  function finish(toggle: boolean) {
    if (!toggle && !value.trim()) return
    p.update({
      ...n,
      done: toggle ? !n.done : n.done,
      replies: value.trim() ? [...n.replies, value.trim()] : n.replies,
    })
    setValue('')
    edit(false)
  }
  const ToggleIcon = n.done ? RotateCcw : Check
  return (
    <m.article
      className={`thread ${focused ? 'focused' : ''} ${n.done ? 'closed' : ''}`}
      {...fade}
      ref={thread}
      onPointerEnter={() => p.hover(n)}
      onPointerLeave={() => p.hover()}
    >
      <div className="thread-top">
        <Button className="locator" onClick={() => p.focus(n)} aria-label={`定位 ${n.target}`}>
          <span className="badge">{paper ? String(id).padStart(2, '0') : id}</span>
          <code>
            {p.scope === 'open' && <span>#{n.version} · </span>}
            {n.target}
          </code>
          {n.version !== p.version && <ArrowUpRight />}
        </Button>
        <span className="grow" />
        <time>{n.time}</time>
        <Tool label="复制标注引用" className="thread-copy" onClick={() => p.copy(`${refFor(n.version)}#n${n.id}`)}>
          <Copy />
        </Tool>
      </div>
      <Button className="thread-body" onClick={() => p.focus(n)} aria-label={n.text}>
        {n.quote && <blockquote>{n.quote}</blockquote>}
        <p>{n.text}</p>
      </Button>
      {n.replies.map((text, i) => (
        <div className="reply" key={i}>
          <CornerDownRight />
          <span>{text}</span>
        </div>
      ))}
      <AnimatePresence initial={false}>
        {reply && (
          <m.div
            className="reply-box"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
          >
            <textarea
              rows={2}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              autoFocus
              placeholder="回复这条标注…"
              aria-label="回复内容"
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault()
                  edit(false)
                  setValue('')
                }
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  finish(false)
                }
              }}
            />
          </m.div>
        )}
      </AnimatePresence>
      <div className="thread-actions">
        {!reply ? (
          <Button className="text-action" onClick={() => edit(true)}>
            <MessageSquare />
            回复
          </Button>
        ) : (
          <>
            <Button
              className="text-action"
              onClick={() => {
                edit(false)
                setValue('')
              }}
            >
              取消
            </Button>
            <Button className="primary press" onClick={() => finish(false)} disabled={!value.trim()}>
              发送
              <ArrowUp />
            </Button>
          </>
        )}
        <span className="grow" />
        <Button className="text-action resolve" onClick={() => finish(true)}>
          <ToggleIcon />
          {value.trim() ? '回复并' : ''}
          {n.done ? '重新打开' : '标为已处理'}
        </Button>
      </div>
    </m.article>
  )
}

function FileGroup({ items, p }: { items: Item[]; p: NotesProps }) {
  const [fold, setFold] = useState(false)
  const focused = items.find((note) => note.id === p.active)?.id
  useEffect(() => {
    if (focused) setFold(false)
  }, [focused])
  const { Icon, path } = files[items[0].file]
  return (
    <section>
      <Button className="group-head" onClick={() => setFold(!fold)} aria-expanded={!fold}>
        <ChevronRight className={fold ? '' : 'down'} />
        <Icon />
        <span>{path}</span>
        <small>{items.length}</small>
      </Button>
      <AnimatePresence initial={false}>
        {!fold && (
          <m.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="group-content"
          >
            {items.map((n) => (
              <Thread n={n} key={n.id} p={p} />
            ))}
          </m.div>
        )}
      </AnimatePresence>
    </section>
  )
}

function ScopeMenu({ p, here, open }: { p: NotesProps; here: number; open: number }) {
  const scopes = [
    { value: 'here', label: '本版标注', count: here },
    { value: 'open', label: '全部待处理', count: open },
  ] as const
  const selection = scopes[p.scope === 'here' ? 0 : 1]
  return (
    <Picker
      label="标注范围"
      className="scope"
      display={
        <>
          <span>{selection.label}</span>
          <small>{selection.count}</small>
        </>
      }
    >
      {scopes.map((s) => (
        <Pick
          className="scope-option"
          key={s.value}
          aria-current={s.value === p.scope ? 'true' : undefined}
          onClick={() => p.setScope(s.value)}
        >
          {s.label}
          <small>{s.count}</small>
          {s.value === p.scope && <Check />}
        </Pick>
      ))}
    </Picker>
  )
}

export function Notes(p: NotesProps) {
  const [showClosed, expand] = useState(false)
  const here = p.all.filter((n) => n.version === p.version)
  const open = p.all.filter((n) => !n.done)
  const closed = here.filter((n) => n.done)
  const items = p.scope === 'here' ? here.filter((n) => !n.done) : open
  const chapters = files.map((_, i) => items.filter((n) => n.file === i)).filter((a) => a.length)
  useEffect(() => {
    if (p.active && closed.some((n) => n.id === p.active)) expand(true)
  }, [p.active])
  return (
    <m.aside
      className="notes"
      aria-label="标注栏"
      initial={{ opacity: 0, x: 12 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 12 }}
    >
      <div className="notes-head">
        <div className="notes-title">
          {p.skin === 'light' ? (
            <ScopeMenu p={p} here={here.length} open={open.length} />
          ) : (
            <>
              <h2>标注</h2>
              <span>{here.length}</span>
            </>
          )}
          <span className="grow" />
          <Tool label={p.eye ? '隐藏标记' : '显示标记'} active={p.eye} onClick={p.toggleEye}>
            {p.eye ? <Eye /> : <EyeOff />}
          </Tool>
          <Tool label="关闭标注栏" onClick={p.close}>
            <PanelRightClose />
          </Tool>
        </div>
        {p.skin !== 'light' && (
          <div className="scope-tabs well">
            {(['here', 'open'] as const).map((k, i) => (
              <Button aria-pressed={p.scope === k} key={k} onClick={() => p.setScope(k)}>
                {p.scope === k && <m.span className="glider" layoutId="active-scope" />}
                <span>{i ? '全部待处理' : '本版'}</span>
                <small>{i ? open.length : here.length}</small>
              </Button>
            ))}
          </div>
        )}
      </div>
      <div className="notes-scroll">
        <AnimatePresence mode="wait" initial={false}>
          <m.div {...fade} key={p.scope + '-' + p.version}>
            {chapters.map((items) => (
              <FileGroup key={items[0].file} items={items} p={p} />
            ))}
            {!chapters.length && (
              <div className="done-msg">
                <CircleCheck />
                {p.scope === 'here' ? '本版没有待处理的标注' : '所有标注均已处理'}
              </div>
            )}
            {p.scope === 'here' && closed.length > 0 && (
              <section className="resolved">
                <Button aria-expanded={showClosed} className="group-head" onClick={() => expand(!showClosed)}>
                  <ChevronRight className={showClosed ? 'down' : ''} />
                  <CircleCheck />
                  已处理 <small>{closed.length}</small>
                </Button>
                {showClosed &&
                  closed.map((n) => (
                    <div key={n.id}>
                      <span className="resolved-file">{files[n.file].path}</span>
                      <Thread n={n} p={p} />
                    </div>
                  ))}
              </section>
            )}
          </m.div>
        </AnimatePresence>
      </div>
    </m.aside>
  )
}
