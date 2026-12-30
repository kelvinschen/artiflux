import { ChevronRight, Eye, EyeOff, MessageSquareDashed, PanelRightClose } from 'lucide-react'
import { AnimatePresence, useIsPresent } from 'motion/react'
import * as m from 'motion/react-m'
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PageResult } from '../../core/model.ts'
import { Resize } from '../Resize.tsx'
import { Button, Tabs, Tool } from '../ui/index.tsx'
import { type Note, signature } from './note.ts'
import { Remark } from './Remark.tsx'
import { Thread } from './Thread.tsx'
import './Notes.css'

interface Props {
  /** The delivery that new remarks are about. */
  reference: string
  files: ReadonlySet<string>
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
  onPins: () => void
  onClose: () => void
  onFocus: (note: Note, i?: number) => void
}

const hidden = { opacity: 0, x: 18 }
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
  reference,
  files,
  notes,
  pending,
  results,
  file,
  comparing,
  selected,
  reveal,
  showPins,
  editor,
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
        <Remark
          reference={reference}
          file={!whole && files.has(file) ? file : undefined}
          hidden={Boolean(editor)}
          onSaved={setSent}
        />
      </Tabs.Root>
    </m.aside>
  )
}
