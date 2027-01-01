import { ChevronRight, Eye, EyeOff, MessageSquareDashed, PanelRightClose } from 'lucide-react'
import { AnimatePresence, useIsPresent } from 'motion/react'
import * as m from 'motion/react-m'
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PageResult, Version } from '../../core/model.ts'
import { Resize } from '../Resize.tsx'
import { Button, Tabs, Tool } from '../ui/index.tsx'
import { type Note, signature } from './note.ts'
import { Remark, Staged } from './Remark.tsx'
import { Discussion, Resolved } from './Resolved.tsx'
import type { Batch } from './useBatch.ts'
import './Notes.css'

export type Reveal = { path: string } | { note: string; whole: boolean }

interface Props {
  /** The delivery that new remarks are about. */
  reference: string
  batch: Batch
  files: ReadonlySet<string>
  scope: string
  versions: Version[]
  arrivals: { id: string }[]
  pending: Note[]
  results?: PageResult[]
  file: string
  compare?: string
  selected?: Note
  reveal?: Reveal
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
  reference,
  batch,
  files,
  scope,
  versions,
  arrivals,
  pending,
  results,
  file,
  compare,
  selected,
  reveal,
  showPins,
  editor,
  onPins,
  onClose,
  onFocus,
}: Props) {
  const notice = reveal && 'note' in reveal ? reveal : undefined
  const [whole, setWhole] = useState(notice?.whole ?? false)
  const [jump, setJump] = useState(notice?.note)
  const target = whole ? undefined : file
  const panel = useRef<HTMLElement>(null)
  const present = useIsPresent()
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
  const here = all.filter((n) => n.target === file)
  const groups = [...Map.groupBy(all, (n) => n.target ?? '')].sort(([a], [b]) => a.localeCompare(b))
  const shownResults = results?.filter((r) => whole || r.target === file)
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
  useEffect(() => {
    if (editor) setScope(false)
  }, [Boolean(editor)])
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
  useLayoutEffect(() => {
    if (reveal && 'path' in reveal) setScope(reveal.path.endsWith('/'))
  }, [reveal])
  useLayoutEffect(() => {
    if (!reveal || !('path' in reveal) || !whole) return
    const groups = panel.current!.querySelectorAll<HTMLDetailsElement>(
      `.note-group:has(> summary[title^="${CSS.escape(reveal.path)}"])`,
    )
    groups.forEach(unfold)
    groups[0]?.scrollIntoView({ block: 'start' })
  }, [reveal, whole])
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
            badge={compare ? n.ref.split('/')[1] : n.ref !== reference ? `来自 ${n.ref.split('/')[1]}` : n.id}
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
        <Resize label="调整标注栏宽度" name="--notes-width" edge="left" min={280} share={0.45} />
        <div className="between notes-head">
          <Tabs.List className="switch" aria-label="标注范围">
            <Tabs.Tab value="file">当前文件 {pending.filter((n) => n.target === file).length}</Tabs.Tab>
            <Tabs.Tab value="all" disabled={Boolean(editor)}>
              全部文件 {pending.length}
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
          <Staged batch={batch} />
          {whole
            ? groups.map(([path, items]) => (
                <details className="note-group" key={path} open onToggle={(e) => hold(e.currentTarget)}>
                  <summary title={path || '整个版本'}>
                    <ChevronRight className="disclosure" />
                    <span className="truncate">{path || '整个版本'}</span>
                    <small>{pending.filter((n) => (n.target ?? '') === path).length || ''}</small>
                  </summary>
                  {cards(items)}
                </details>
              ))
            : cards(here)}
          <Resolved
            key={target}
            scope={scope}
            compare={compare}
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
              {whole ? '还没有标注' : '这个文件还没有标注'}
              <small className="tip">按 A 或点画面下方的按钮选中内容，也可以在下面直接写</small>
              {!whole && !!pending.length && (
                <Button className="elsewhere" onClick={() => setScope(true)}>
                  查看全部文件的 {pending.length} 条
                </Button>
              )}
            </div>
          )}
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
        {!editor && (
          <Remark reference={reference} file={!whole && files.has(file) ? file : undefined} batch={batch} />
        )}
      </Tabs.Root>
    </m.aside>
  )
}
