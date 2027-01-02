import { useQuery } from '@tanstack/react-query'
import { Check, Eye, EyeOff, ListFilter, MessageSquareDashed, PanelRightClose, X } from 'lucide-react'
import { AnimatePresence, useIsPresent } from 'motion/react'
import * as m from 'motion/react-m'
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import type { Revision } from '../../core/model.ts'
import { errorMessage, resolved } from '../client.ts'
import { Resize } from '../Resize.tsx'
import { Button, Picker, PickerItem, Tool } from '../ui/index.tsx'
import { type Note, pageName, sourceName } from './note.ts'
import { Remark, Staged } from './Remark.tsx'
import { Discussion, Resolved } from './Resolved.tsx'
import type { Batch } from './useBatch.ts'
import './Notes.css'

interface Props {
  /** The delivery that new remarks are about. */
  view: Revision
  batch: Batch
  scope: string
  arrivals: { id: string }[]
  pending: Note[]
  file: string
  source?: string
  onSource: (source?: string) => void
  selected?: Note
  reveal?: string
  scroll?: number
  showPins: boolean
  editor?: ReactNode
  onPins: () => void
  onClose: () => void
  onFocus: (note: Note, i?: number) => void
}

const hidden = { opacity: 0, x: 18 }

/** Unfold at once, since what follows scrolls to a place inside. */
function unfold(group: HTMLDetailsElement) {
  group.style.setProperty('--expand', '0ms')
  group.open = true
  group.offsetHeight // Applies the style while nothing animates.
  group.style.removeProperty('--expand')
}

export function Notes({
  view,
  batch,
  scope,
  arrivals,
  pending,
  file,
  source,
  onSource,
  selected,
  reveal,
  scroll,
  showPins,
  editor,
  onPins,
  onClose,
  onFocus,
}: Props) {
  const { data: history = [], error } = useQuery(resolved(scope))
  const [jump, setJump] = useState(reveal)
  const panel = useRef<HTMLElement>(null)
  const present = useIsPresent()
  useLayoutEffect(() => {
    if (scroll) panel.current?.querySelector('.discussion')?.scrollTo(0, scroll)
  }, [])
  const [rows, setRows] = useState(() => pending.map((note) => ({ note, held: false })))
  // A reply can close the very card being read or edited. Keep that card and its editor in place.
  useLayoutEffect(() => {
    const live = new Set(pending.map((n) => n.id))
    const container = panel.current!.querySelector('.discussion')!.getBoundingClientRect()
    const keep = rows.filter(({ note, held }) => {
      if (live.has(note.id)) return false
      const node = panel.current!.querySelector(`[data-note="${note.id}"]`)
      if (!node) return false
      if (node.querySelector('textarea')) return true
      if (!held && !arrivals.some((r) => r.id === note.id)) return false
      const box = node.getBoundingClientRect()
      return box.bottom > container.top && box.top < container.bottom
    })
    setRows([...pending.map((note) => ({ note, held: false })), ...keep.map(({ note }) => ({ note, held: true }))])
  }, [pending])
  const held = new Set(rows.filter((r) => r.held).map((r) => r.note.id))
  const matches = (note: { target?: string }) => !source || note.target === source
  const visible = rows
    .map((r) => r.note)
    .filter(matches)
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || Number(b.id) - Number(a.id))
  const openIds = new Set(visible.map((n) => n.id))
  const closed = history.filter((item) => matches(item) && !openIds.has(item.id))
  const sources = new Map<string, string>()
  for (const note of [...pending, ...history]) {
    if (note.target && !sources.has(note.target))
      sources.set(note.target, view.views.find((v) => v.path === note.target)?.title ?? sourceName(note)!)
  }
  const sourceTitle = source && (sources.get(source) ?? pageName(view, source))
  const active = selected?.status === 'resolved' && matches(selected) ? selected : undefined
  const { sent } = batch
  function filter(path?: string) {
    if (source === path) return
    if (held.size) setRows(pending.map((note) => ({ note, held: false })))
    onSource(path)
    setJump(undefined)
    panel.current?.querySelector('.discussion')?.scrollTo(0, 0)
  }
  function lead(id?: string, reply = false) {
    if (!id || editor) return
    const node = panel.current!.querySelector(`[data-note="${CSS.escape(id)}"]`)
    if (!node) return
    for (let group = node.closest('details'); group; group = group.parentElement?.closest('details') ?? null)
      unfold(group)
    if (reply) {
      const latest = Array.from(node.querySelectorAll('.reply')).at(-1) ?? node
      latest.scrollIntoView({ block: 'center' })
      latest.classList.add('arrived')
      setJump(undefined)
    } else node.scrollIntoView({ block: 'nearest' })
  }
  useLayoutEffect(() => {
    if (selected?.status === 'open') lead(selected.id)
  }, [selected?.id, Boolean(editor)])
  useLayoutEffect(() => lead(sent), [sent])
  const arrival = jump ? { id: jump, show: () => lead(jump, true) } : undefined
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
      <div className="scope">
        <Resize />
        <div className="between notes-head">
          <h2>
            标注 <small title="未解决">{pending.filter(matches).length}</small>
          </h2>
          {source && (
            <Button
              className="source-chip"
              onClick={() => filter()}
              aria-label={`清除来源筛选 ${sourceTitle}`}
              title={sourceTitle}
            >
              <span className="truncate">{sourceTitle}</span>
              <X />
            </Button>
          )}
          <div className="tools">
            {sources.size > 1 && (
              <Picker className="icon" label="按来源筛选" trigger={<ListFilter />}>
                <PickerItem className="option" aria-current={!source || undefined} onClick={() => filter()}>
                  <span className="truncate">全部标注</span>
                  {!source && <Check />}
                </PickerItem>
                {Array.from(sources)
                  .sort(([a], [b]) => Number(b === file) - Number(a === file))
                  .map(([path, name]) => (
                    <PickerItem
                      key={path}
                      className="option"
                      aria-current={source === path || undefined}
                      title={path}
                      onClick={() => filter(path)}
                    >
                      <span className="truncate">{name}</span>
                      {path === file && <small>当前页</small>}
                      {source === path && <Check />}
                    </PickerItem>
                  ))}
              </Picker>
            )}
            <Tool label={showPins ? '隐藏标记' : '显示标记'} onClick={onPins} aria-pressed={showPins}>
              {showPins ? <Eye /> : <EyeOff />}
            </Tool>
            <Tool label="收起标注" onClick={onClose}>
              <PanelRightClose />
            </Tool>
          </div>
        </div>
        <section
          className="discussion"
          aria-label="标注列表"
          onScroll={({ currentTarget }) => {
            const title = currentTarget.querySelector<HTMLElement>('.resolved > summary')
            title?.style.setProperty('--fold-offset', `${currentTarget.scrollTop}px`)
          }}
        >
          {editor}
          <Staged view={view} batch={batch} />
          <AnimatePresence initial={false}>
            {visible.map((n) => (
              <Discussion
                key={n.id}
                note={n}
                reference={held.has(n.id) ? n.note_ref : undefined}
                active={n.id === selected?.id}
                onShow={arrival?.id === n.id ? arrival.show : undefined}
                badge={n.id}
                onFocus={onFocus}
              />
            ))}
          </AnimatePresence>
          {error && <p role="alert">{errorMessage(error)}</p>}
          <Resolved
            key={source}
            items={closed}
            destination={arrival ?? (active && { id: active.id, note: active, show: () => lead(active.id) })}
            onFocus={onFocus}
          />
          {!editor && !batch.staged.length && !visible.length && !closed.length && !error && (
            <div className="empty">
              <MessageSquareDashed />
              还没有标注
              <small className="tip">按 A 或点画面下方的按钮选中内容，也可以在下面直接写</small>
            </div>
          )}
        </section>
        {!editor && <Remark view={view} file={file} batch={batch} />}
      </div>
    </m.aside>
  )
}
