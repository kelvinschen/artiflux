import { useQuery } from '@tanstack/react-query'
import { Check, ChevronDown, ChevronRight } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { annotations, errorMessage, type ResolvedNote } from '../client.ts'
import { when } from '../format.ts'
import { Button } from '../ui/index.tsx'
import { Avatar } from './Avatar.tsx'
import { authorName, type Note, sourceName } from './note.ts'
import { Thread } from './Thread.tsx'
import './Resolved.css'

type Focus = (note: Note, index?: number) => void
type Navigation = {
  destination?: { id: string; note?: Note; show: () => void }
  onFocus: Focus
}

/** A link, a live reply and a preview all open the original thread. */
export function Discussion({
  reference,
  note,
  active,
  badge,
  onShow,
  onFocus,
}: {
  reference?: string
  note?: Note
  active?: boolean
  badge?: string
  onShow?: () => void
  onFocus: Focus
}) {
  const { data, error, isFetching } = useQuery(annotations(reference ?? ''))
  const current = data?.[0] ?? note
  const show = useRef(onShow)
  useEffect(() => {
    if (!current || isFetching) return
    show.current?.()
    show.current = undefined
  }, [current, isFetching])
  if (!current) return <p className="empty">{error ? errorMessage(error) : '正在打开讨论…'}</p>
  return <Thread note={current} active={!!active} badge={badge} onFocus={onFocus} />
}

function Summary({ item, destination, onFocus }: Navigation & { item: ResolvedNote }) {
  const [open, setOpen] = useState(false)
  const preview = useRef<HTMLDivElement>(null)
  const [name, version] = item.ref.split('/')
  useLayoutEffect(() => {
    if (destination) setOpen(true)
  }, [destination?.id])
  return (
    <div className="note-preview" ref={preview}>
      <Button aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="preview-location">
          {item.target && <span className="truncate">{sourceName(item)}</span>}
          <code>{version}</code>
          <time dateTime={item.resolved_at}>{when(item.resolved_at)}</time>
          <ChevronDown />
        </span>
        {!open && (
          <>
            <span className="question truncate">{item.question || '已撤回'}</span>
            {item.resolver && (
              <span className="answer">
                <Avatar author={item.resolver} />
                <span>
                  <b>{authorName(item.resolver)}</b> {item.comment ?? '已解决'}
                </span>
              </span>
            )}
          </>
        )}
      </Button>
      {open && (
        <Discussion
          note={destination?.note}
          reference={destination?.note ? undefined : `${name}/note@${item.id}`}
          active={!!destination?.note}
          onShow={destination?.show ?? (() => preview.current?.scrollIntoView({ block: 'nearest' }))}
          onFocus={onFocus}
        />
      )}
    </div>
  )
}

const chunk = 20

function Summaries({ items, destination, onFocus }: Navigation & { items: ResolvedNote[] }) {
  // Count from the end so incoming resolutions never push an open editor out of the rendered list.
  const [hidden, setHidden] = useState(() => Math.max(0, items.length - chunk))
  const end = Math.max(chunk, items.length - hidden)
  useLayoutEffect(() => {
    if (!destination) return
    const index = items.findIndex((item) => item.id === destination.id)
    if (index >= end) setHidden(Math.max(0, items.length - index - chunk))
  }, [items, destination?.id])
  function more(node: HTMLDivElement | null) {
    if (!node) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setHidden(Math.max(0, items.length - end - chunk))
      },
      { root: node.closest('.discussion'), rootMargin: '480px 0px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }
  return (
    <>
      {items.slice(0, end).map((item) => (
        <Summary
          key={item.id}
          item={item}
          destination={destination?.id === item.id ? destination : undefined}
          onFocus={onFocus}
        />
      ))}
      {end < items.length && <div ref={more} />}
    </>
  )
}

export function Resolved({ items, destination, onFocus }: Navigation & { items: ResolvedNote[] }) {
  const section = useRef<HTMLDetailsElement>(null)
  const [open, setOpen] = useState(!!destination)
  // New resolutions can push the focused editor below the viewport.
  useLayoutEffect(() => {
    section.current?.querySelector('textarea:focus')?.scrollIntoView({ block: 'nearest' })
  }, [items])
  useLayoutEffect(() => {
    if (destination) setOpen(true)
  }, [destination?.id])
  if (!items.length) return null
  return (
    <details className="resolved" ref={section} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <ChevronRight className="disclosure" />
        <span>
          <Check />
          已解决 · {items.length}
        </span>
      </summary>
      <Summaries items={items} destination={destination} onFocus={onFocus} />
    </details>
  )
}
