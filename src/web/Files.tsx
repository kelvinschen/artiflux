import {
  Braces,
  ChevronDown,
  Copy,
  File,
  FileCode2,
  FileText,
  Folder,
  GitCommitHorizontal,
  Image,
  MessageSquare,
  PanelLeftClose,
  Search,
  X,
} from 'lucide-react'
import * as m from 'motion/react-m'
import { type KeyboardEvent, memo, type Ref, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { Revision } from '../core/model.ts'
import { Brand } from './Brand.tsx'
import { copyRef } from './client.ts'
import { Resize } from './Resize.tsx'
import type { Note } from './review.ts'
import { Button, notify, Tool } from './ui/index.tsx'
import { About } from './Versions.tsx'

/** Where the files float over the window, as in app.css. */
export const narrow = matchMedia('(max-width: 1090px)')

interface Props {
  view: Revision
  original?: Revision
  file: string
  files: ReadonlySet<string>
  paths: string[]
  /** Open notes across every version. A draft has none. */
  pending?: Note[]
  folded: boolean
  fold?: Ref<HTMLButtonElement>
  onFold: () => void
  onFile: (file: string) => void
  /** Show what was said about a file, or a folder when the path ends with a slash. */
  onDiscuss: (path: string) => void
}

function fileIcon(path: string) {
  if (/\.(png|jpe?g|svg|gif|webp|avif)$/i.test(path)) return Image
  if (/\.(md|txt)$/i.test(path)) return FileText
  if (/\.json$/i.test(path)) return Braces
  if (/\.(html?|css|[cm]?[jt]sx?)$/i.test(path)) return FileCode2
  return File
}

const deltas: Record<string, string> = { A: '新增', M: '已修改', D: '已删除' }
function Delta({ change }: { change?: string }) {
  return (
    change && (
      <code className="delta" data-change={change}>
        <span aria-hidden="true">{change}</span>
        <span className="sr">{deltas[change]}</span>
      </code>
    )
  )
}

/** The one sign for open notes, whether for a file, a folder or everything. */
export function Bubble({
  notes = [],
  path,
  onDiscuss,
}: {
  notes?: Note[]
  path?: string
  onDiscuss?: Props['onDiscuss']
}) {
  const { length } = notes
  const first = useRef(length)
  if (path && !length) return null
  const bubble = (
    <m.small
      key={length}
      className="bubble"
      // Only a count that changes under the reader pops.
      initial={length !== first.current && { scale: 0.4 }}
      animate={{ scale: 1 }}
      transition={{ type: 'spring', duration: 0.5, bounce: 0.55 }}
    >
      <MessageSquare />
      {length > 0 && (
        <span>
          {length}
          <span className="sr"> 条未解决</span>
        </span>
      )}
    </m.small>
  )
  if (!path || !onDiscuss) return bubble
  return (
    <Tool
      className="talk"
      label={`查看 ${path} 的 ${length} 条未解决标注`}
      hint={
        <>
          {notes.slice(0, 3).map((n) => (
            <span className="truncate" key={n.id}>
              {n.text}
            </span>
          ))}
          {length > 3 && <span>还有 {length - 3} 条</span>}
        </>
      }
      onClick={() => onDiscuss(path)}
    >
      {bubble}
    </Tool>
  )
}

/** The last part of a path, with the letters a search found in it. */
function Name({ path, from, find }: { path: string; from: number; find: string }) {
  const end = path.endsWith('/') ? path.length - 1 : path.length
  const at = find ? path.toLowerCase().lastIndexOf(find) : -1
  const start = Math.max(at, from)
  const stop = Math.min(at + find.length, end)
  return (
    <span className="truncate" title={path} aria-hidden={end === path.length || undefined}>
      {at < 0 || start >= stop ? (
        path.slice(from, end)
      ) : (
        <>
          {path.slice(from, start)}
          <mark>{path.slice(start, stop)}</mark>
          {path.slice(stop, end)}
        </>
      )}
    </span>
  )
}

interface TreeProps extends Pick<Props, 'paths' | 'file' | 'onFile' | 'onDiscuss'> {
  /** Lower case. */
  find: string
  found?: string
  threads: Map<string, Note[]>
  changes: Map<string, string>
  prefix?: string
}

const Tree = memo(function Tree({ prefix = '', ...props }: TreeProps) {
  const { paths, file, find, found, threads, changes, onFile, onDiscuss } = props
  /** Folders that were unfolded once, and whether the reader left them open. */
  const [opened, setOpened] = useState<ReadonlyMap<string, boolean>>(() => new Map())
  const dirs = new Map<string, string[]>()
  const leaves: string[] = []
  for (const path of paths) {
    const slash = path.indexOf('/', prefix.length)
    if (slash === -1) leaves.push(path)
    else {
      const dir = path.slice(0, slash + 1)
      if (!dirs.has(dir)) dirs.set(dir, [])
      dirs.get(dir)!.push(path)
    }
  }
  const hit = (path: string) => !!find && path.toLowerCase().includes(find)
  return (
    <>
      {[...dirs].map(([dir, children]) => {
        const open = file.startsWith(dir) || children.some(hit)
        return (
          <details
            key={dir}
            open={open || opened.get(dir)}
            onToggle={(event) => {
              const { open } = event.currentTarget
              // What a search unfolds goes back afterwards.
              setOpened((prev) => {
                const next = find ? (prev.get(dir) ?? false) : open
                return prev.get(dir) === next ? prev : new Map(prev).set(dir, next)
              })
            }}
          >
            <summary className="item">
              <Folder />
              <Name path={dir} from={prefix.length} find={find} />
              <Bubble
                path={dir}
                notes={children.flatMap((path) => threads.get(path) ?? [])}
                onDiscuss={onDiscuss}
              />
              <ChevronDown className="tree-toggle" />
            </summary>
            {(open || opened.has(dir)) && (
              <div className="branches">
                <Tree {...props} paths={children} prefix={dir} />
              </div>
            )}
          </details>
        )
      })}
      {leaves.map((path) => {
        const Icon = fileIcon(path)
        return (
          <div className="leaf" key={path}>
            <Button
              className="item"
              aria-current={path === file || undefined}
              data-hit={hit(path) ? path : undefined}
              data-found={path === found || undefined}
              onClick={() => onFile(path)}
            >
              <Icon />
              <span className="sr">打开 {path}</span>
              <Name path={path} from={prefix.length} find={find} />
              <Delta change={changes.get(path)} />
            </Button>
            <Bubble path={path} notes={threads.get(path)} onDiscuss={onDiscuss} />
          </div>
        )
      })}
    </>
  )
})

/**
 * Sends a row's highlight from the row that had it. Only a new choice travels.
 * Otherwise the highlight is part of its row and moves with it.
 */
function travel(from: Element | null, to: Element, layer: '::before' | '::after', bare: PropertyIndexedKeyframes) {
  if (!from || from === to || !from.checkVisibility()) return
  const list = to.closest('nav')!
  const a = from.getBoundingClientRect()
  const b = to.getBoundingClientRect()
  const style = getComputedStyle(list, layer)
  const timing = {
    duration: Number.parseFloat(style.transitionDuration) * 1000,
    easing: style.transitionTimingFunction,
  }
  const down = a.top - b.top
  list.animate(
    {
      opacity: [1, 1],
      margin: [`${down}px ${b.right - a.right}px ${-down}px ${a.left - b.left}px`, '0px'],
    },
    { ...timing, pseudoElement: layer },
  )
  to.animate(bare, timing)
}

export function Files({
  view,
  original,
  file,
  files,
  paths,
  pending,
  folded,
  fold,
  onFold,
  onFile,
  onDiscuss,
}: Props) {
  const threads = useMemo(() => Map.groupBy(pending ?? [], (n) => n.target ?? ''), [pending])
  const changes = useMemo(() => {
    const result = new Map<string, string>()
    if (original) {
      const left = new Map(original.files.map((f) => [f.path, f.oid]))
      for (const f of view.files) if (f.oid !== left.get(f.path)) result.set(f.path, left.has(f.path) ? 'M' : 'A')
      for (const f of original.files) if (!files.has(f.path)) result.set(f.path, 'D')
    }
    return result
  }, [view, original, files])
  const [query, setQuery] = useState('')
  const find = query.trim().toLowerCase()
  const [searching, setSearching] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLInputElement>(null)
  function endSearch() {
    setQuery('')
    setSearching(false)
    opener.current!.focus()
  }
  useEffect(() => {
    if (!folded) return
    setQuery('')
    setSearching(false)
  }, [folded])
  /** Matching files from top to bottom, as the tree shows them. */
  const [hits, setHits] = useState<string[]>([])
  const [at, setAt] = useState(0)
  const found = find ? hits[at] : undefined
  const list = useRef<HTMLElement>(null)
  const lastChosen = useRef<Element>(null)
  const lastFound = useRef<Element>(null)

  useLayoutEffect(() => {
    const item = list.current!.querySelector('[aria-current]')
    if (item && !folded) {
      item.scrollIntoView({ block: 'nearest' })
      travel(lastChosen.current, item, '::before', { backgroundColor: ['transparent', 'transparent'] })
    }
    lastChosen.current = item
  }, [file, folded])
  useLayoutEffect(() => {
    // The reader may have folded a folder that is open by default.
    for (const folder of list.current!.querySelectorAll<HTMLDetailsElement>('details:has([data-hit])'))
      folder.open = true
    setHits([...list.current!.querySelectorAll<HTMLElement>('[data-hit]')].map((row) => row.dataset.hit!))
    setAt(0)
  }, [find, paths])
  useLayoutEffect(() => {
    const item = list.current!.querySelector('[data-found]')
    if (item) {
      item.scrollIntoView({ block: 'nearest' })
      travel(lastFound.current, item, '::after', { boxShadow: ['none', 'none'] })
    }
    lastFound.current = item
  }, [found])

  function onKeyDown(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing) return
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (step && hits.length) setAt((at + step + hits.length) % hits.length)
    else if (e.key === 'Enter' && found) onFile(found)
    else if (e.key === 'Escape') endSearch()
    else return
    e.preventDefault()
  }
  return (
    <aside
      className="rail"
      aria-label="文件"
      inert={folded}
      // Before the hint of the focused button takes the key for itself.
      onKeyDownCapture={(e) => {
        if (e.key !== 'Escape' || searching || e.nativeEvent.isComposing || !narrow.matches) return
        e.preventDefault()
        onFold()
      }}
    >
      <div className="rail-head">
        <div className="between" inert={searching}>
          <About view={view} original={original} file={file} />
          <Tool ref={fold} label="收起文件栏" onClick={onFold}>
            <PanelLeftClose />
          </Tool>
        </div>
        <search
          className="find"
          data-open={searching || undefined}
          onBlur={(e) => {
            if (!find && !e.currentTarget.contains(e.relatedTarget)) setSearching(false)
          }}
        >
          <Tool
            ref={opener}
            label="搜索文件"
            aria-expanded={searching}
            onClick={() => {
              flushSync(() => setSearching(true))
              field.current!.focus()
            }}
          >
            <Search />
          </Tool>
          <div inert={!searching}>
            <input
              ref={field}
              type="search"
              aria-label="搜索文件"
              placeholder="搜索文件"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKeyDown}
            />
            <output>
              {find && (hits.length ? `${at + 1}/${hits.length}` : '无匹配')}
              <span className="sr">{found}</span>
            </output>
            <Button className="icon" aria-label="关闭搜索" onClick={endSearch}>
              <X />
            </Button>
          </div>
        </search>
      </div>
      <nav
        ref={list}
        className="sliding"
        aria-label="切换文件"
        data-finding={(find && hits.length > 0) || undefined}
        onTransitionEnd={(e) => {
          // A folder that was still unfolding may have pushed the match out of sight.
          if (e.pseudoElement === '::details-content')
            list.current!.querySelector('[data-found]')?.scrollIntoView({ block: 'nearest' })
        }}
      >
        <Tree
          paths={paths}
          file={file}
          find={find}
          found={found}
          threads={threads}
          changes={changes}
          onFile={onFile}
          onDiscuss={onDiscuss}
        />
      </nav>
      {pending && (
        <Button className="rail-copy" onClick={() => copyRef(view.ref, notify)}>
          <GitCommitHorizontal />
          {view.ref}
          <Copy className="copy-glyph" />
        </Button>
      )}
      <Brand />
      <Resize label="调整文件栏宽度" name="--files-width" edge="right" min={160} share={0.3} />
    </aside>
  )
}
