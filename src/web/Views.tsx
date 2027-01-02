import {
  AppWindow,
  AudioLines,
  Braces,
  Check,
  ChevronUp,
  File,
  FileText,
  Film,
  Image,
  Shapes,
  Table2,
  TextAlignStart,
} from 'lucide-react'
import { useRef } from 'react'
import { format, type View } from '../core/model.ts'
import { Button, Picker, PickerItem } from './ui/index.tsx'

const icons = {
  canvas: Shapes,
  html: AppWindow,
  markdown: FileText,
  image: Image,
  data: Table2,
  json: Braces,
  video: Film,
  audio: AudioLines,
  text: TextAlignStart,
  binary: File,
}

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
  selected,
  onChoose,
}: {
  views: View[]
  selected: number
  onChoose: (path: string) => void
}) {
  const currentItem = useRef<HTMLButtonElement>(null)
  if (views.length < 2) return null
  const current = views[selected]
  const title = current?.title ?? '切换入口'
  const types = views.map(({ path }) => (/\.json$/i.test(path) ? 'json' : format(path)))
  const mixed = types.some((type) => type !== types[0])
  function label(index: number) {
    const Icon = icons[types[index]]
    return (
      <>
        {mixed && <Icon />}
        <span className="truncate">{views[index].title}</span>
      </>
    )
  }
  return (
    <nav className="views" aria-label="作品入口">
      {views.length <= 4 && views.every((v) => v.title.length <= 14) && current && (
        <div className="views-list">
          {views.map(({ path, title }, index) => (
            <Button
              key={path}
              title={title}
              aria-pressed={selected === index}
              onClick={() => onChoose(path)}
              tabIndex={selected === index ? 0 : -1}
            >
              {label(index)}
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
        {views.map(({ title, path }, index) => (
          <PickerItem
            key={path}
            title={title}
            ref={selected === index ? currentItem : undefined}
            className="option"
            aria-current={selected === index || undefined}
            onClick={() => onChoose(path)}
          >
            {label(index)}
            {selected === index && <Check />}
          </PickerItem>
        ))}
      </Picker>
    </nav>
  )
}
