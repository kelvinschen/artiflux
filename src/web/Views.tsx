import { Check, ChevronUp } from 'lucide-react'
import { useRef } from 'react'
import type { View } from '../core/model.ts'
import { Button, Picker, PickerItem } from './ui/index.tsx'

// The measuring copy keeps its natural width while the visible label springs to it.
function measureTitle(text: HTMLSpanElement) {
  const label = text.parentElement!
  const observer = new ResizeObserver(([{ contentRect }]) => {
    if (contentRect.width) label.style.width = `${contentRect.width}px`
  })
  observer.observe(text)
  return () => observer.disconnect()
}

export function Views({
  views,
  file,
  onChoose,
}: {
  views: View[]
  file: string
  onChoose: (path: string) => void
}) {
  const currentItem = useRef<HTMLButtonElement>(null)
  if (views.length < 2) return null
  const selected = views.findIndex((v) => v.path === file)
  const current = views[selected]
  const title = current?.title ?? '切换入口'
  return (
    <nav className="views" aria-label="作品入口">
      {views.length <= 4 && views.every((v) => v.title.length <= 14) && current && (
        <div className="views-list">
          {views.map(({ path, title }, index) => (
            <Button
              key={path}
              title={title}
              aria-pressed={selected === index}
              onClick={() => {
                if (path !== file) onChoose(path)
              }}
              onKeyDown={(e) => {
                const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
                if (!by) return
                e.preventDefault()
                const next = (index + by + views.length) % views.length
                e.currentTarget.parentElement!.querySelectorAll('button')[next].focus()
                onChoose(views[next].path)
              }}
              tabIndex={selected === index ? 0 : -1}
            >
              <span className="truncate">{title}</span>
            </Button>
          ))}
          <span aria-hidden className="view-indicator" style={{ translate: `${selected * 100}%` }} />
        </div>
      )}
      <Picker
        label="切换入口"
        value={current && `${current.title}，第 ${selected + 1} 个，共 ${views.length} 个`}
        sideOffset={16}
        initialFocus={() => {
          currentItem.current?.scrollIntoView({ block: 'center' })
          return currentItem.current
        }}
        className="views-picker"
        trigger={
          <>
            {current && (
              <small style={{ width: `${2 * String(views.length).length + 1}ch` }}>
                {selected + 1}/{views.length}
              </small>
            )}
            <span className="view-title">
              <span ref={measureTitle} data-title={title} aria-hidden />
              <span className="truncate" key={title}>
                {title}
              </span>
            </span>
            <ChevronUp />
          </>
        }
      >
        {views.map(({ title, path }) => (
          <PickerItem
            key={path}
            title={title}
            ref={path === file ? currentItem : undefined}
            className="option"
            aria-current={path === file || undefined}
            onClick={() => onChoose(path)}
          >
            <span className="truncate">{title}</span>
            {path === file && <Check />}
          </PickerItem>
        ))}
      </Picker>
    </nav>
  )
}
