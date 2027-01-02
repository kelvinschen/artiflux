import { ChevronRight, Eye, EyeOff, MessageSquareDashed, PanelRightClose } from 'lucide-react'
import { AnimatePresence, useIsPresent } from 'motion/react'
import * as m from 'motion/react-m'
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import type { Revision } from '../../core/model.ts'
import { Resize } from '../Resize.tsx'
import { Button, Tabs, Tool } from '../ui/index.tsx'
import type { Note } from './note.ts'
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

/** Keep a title that stuck to the top in view while its group folds beneath it. */
function hold(group: HTMLDetailsElement) {
  if (group.open) return
  group.firstElementChild!.scrollIntoView({ block: 'nearest' })
  if (getComputedStyle(group, '::details-content').contentVisibility === 'visible')
    requestAnimationFrame(() => hold(group))
}

export function Notes({
  view,
  batch,
  scope,
  arrivals,
  pending,
  file,
  selected,
  reveal,
  scroll,
  showPins,
  editor,
  onPins,
  onClose,
  onFocus,
}: Props) {
  const { ref: reference, versions } = view
  const [whole, setWhole] = useState(true)
  const [jump, setJump] = useState(reveal)
  const target = whole || !file ? undefined : file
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
  const all = rows.map((r) => r.note).sort((a, b) => Number(a.id) - Number(b.id))
  const resolved = selected?.status === 'resolved' ? selected : undefined
  const here = all.filter((n) => n.ref === reference && n.target === file)
  const groups = Map.groupBy(all, (n) => `${n.ref}/${n.target ?? ''}`)
  const { sent } = batch
  function release() {
    if (held.size) setRows(pending.map((note) => ({ note, held: false })))
  }
  function setScope(next: boolean) {
    release()
    setWhole(next)
    setJump(undefined)
    panel.current?.querySelector('.discussion')?.scrollTo(0, 0)
  }
  useLayoutEffect(release, [target, sent])
  /** Bring a note into view, with the other files if it is not about this one. */
  function lead(id?: string, reply = false) {
    if (!id || editor) return
    if (!whole && !here.some((n) => n.id === id) && all.some((n) => n.id === id)) return setWhole(true)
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
    if (resolved && !editor && resolved.target !== file) setWhole(true)
  }, [resolved?.id])
  useLayoutEffect(() => {
    if (selected?.status === 'open') lead(selected.id)
  }, [selected?.id, whole, Boolean(editor)])
  useLayoutEffect(() => lead(sent), [sent, whole])
  const arrival = jump ? { id: jump, show: () => lead(jump, true) } : undefined
  function cards(items: Note[]) {
    return (
      <AnimatePresence initial={false}>
        {items.map((n) => (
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
      <Tabs.Root className="scope" value={whole ? 'all' : 'file'} onValueChange={(v) => setScope(v === 'all')}>
        <Resize />
        <div className="between notes-head">
          <Tabs.List className="switch" aria-label="标注范围">
            <Tabs.Tab value="all" disabled={Boolean(editor)}>
              未解决 {pending.length}
            </Tabs.Tab>
            <Tabs.Tab value="file" disabled={!file || Boolean(editor)}>
              只看本页 {here.filter((n) => !held.has(n.id)).length}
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
        <Tabs.Panel
          className="discussion"
          key={String(whole)}
          value={whole ? 'all' : 'file'}
          onScroll={({ currentTarget }) => {
            const title = currentTarget.querySelector<HTMLElement>('.resolved > summary')
            title?.style.setProperty('--fold-offset', `${currentTarget.scrollTop}px`)
          }}
        >
          {editor}
          <Staged view={view} batch={batch} />
          {whole
            ? Array.from(groups, ([key, items]) => (
                <details className="note-group" key={key} open onToggle={(e) => hold(e.currentTarget)}>
                  <summary title={items[0].target}>
                    <ChevronRight className="disclosure" />
                    <span className="truncate">{items[0].title ?? items[0].target ?? '整版'}</span>
                    <span>· {items[0].ref.split('/')[1]}</span>
                    <small>{items.filter((n) => !held.has(n.id)).length || ''}</small>
                  </summary>
                  {cards(items)}
                </details>
              ))
            : cards(here)}
          <Resolved
            key={target}
            scope={whole ? scope : reference}
            target={target}
            versions={versions}
            visible={new Set(all.map((n) => n.id))}
            destination={
              arrival ?? (resolved && { id: resolved.id, note: resolved, show: () => lead(resolved.id) })
            }
            onFocus={onFocus}
          />
          {!editor && !batch.staged.length && !(whole ? all : here).length && (
            <div className="empty">
              <MessageSquareDashed />
              {whole ? '还没有标注' : '本页还没有标注'}
              <small className="tip">按 A 或点画面下方的按钮选中内容，也可以在下面直接写</small>
              {!whole && !!pending.length && (
                <Button className="elsewhere" onClick={() => setScope(true)}>
                  查看全部 {pending.length} 条
                </Button>
              )}
            </div>
          )}
        </Tabs.Panel>
        {!editor && <Remark view={view} file={target} batch={batch} />}
      </Tabs.Root>
    </m.aside>
  )
}
