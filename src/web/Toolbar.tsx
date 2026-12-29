import {
  Braces,
  Check,
  ChevronDown,
  CodeXml,
  Copy,
  Download,
  Ellipsis,
  Eye,
  File,
  FileCode2,
  FileText,
  Folder,
  GitCommitHorizontal,
  Image,
  PanelLeft,
  PanelLeftOpen,
  PanelRight,
} from 'lucide-react'
import { memo, type Ref, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { type Review, type Revision, webFileLimit } from '../core/model.ts'
import { copyRef, original as fetchText, queries, rawUrl, urlFor } from './client.ts'
import { ReviewMenu } from './Review.tsx'
import { format, hasSource, type Note } from './review.ts'
import { Button, notify, Picker, PickerItem, Tool } from './ui/index.tsx'
import { Exit, VersionMenu } from './Versions.tsx'

export function Brand() {
  return (
    <a className="brand" href="/" aria-label="Artiflux 最近交付">
      <svg viewBox="0 0 28 28" aria-hidden="true">
        <path d="M1 24 11.85 4h5.68L6.68 24ZM10 24 18.6 8.15 21.45 13.4 15.68 24ZM19 24l4.14-7.65L27.3 24Z" />
      </svg>
      <span>Artiflux</span>
    </a>
  )
}

interface Props {
  view: Revision & { review?: Review }
  original?: Revision
  file: string
  files: ReadonlySet<string>
  notes?: Note[]
  /** Open notes across every version. */
  pending: number
  source: boolean
  onSource: (enabled: boolean) => void
  side: boolean
  toggle: Ref<HTMLButtonElement>
  onToggle: () => void
  onFile: (file: string) => void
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

const Files = memo(function Files({
  paths,
  file,
  onFile,
  counts,
  changes,
  prefix = '',
}: {
  paths: string[]
  file: string
  onFile: Props['onFile']
  counts: Map<string, number>
  changes: Map<string, string>
  prefix?: string
}) {
  const [opened, setOpened] = useState<Set<string>>(() => new Set())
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
  return (
    <>
      {[...dirs].map(([dir, children]) => (
        <details
          key={dir}
          open={file.startsWith(dir)}
          onToggle={(event) => {
            const open = event.currentTarget.open
            setOpened((prev) => {
              if (prev.has(dir) === open) return prev
              const next = new Set(prev)
              if (open) next.add(dir)
              else next.delete(dir)
              return next
            })
          }}
        >
          <summary className="item">
            <Folder />
            <span className="truncate">{dir.slice(prefix.length, -1)}</span>
            <ChevronDown className="tree-toggle" />
          </summary>
          {(file.startsWith(dir) || opened.has(dir)) && (
            <div className="branches">
              <Files paths={children} file={file} onFile={onFile} counts={counts} changes={changes} prefix={dir} />
            </div>
          )}
        </details>
      ))}
      {leaves.map((path) => {
        const Icon = fileIcon(path)
        return (
          <Button
            key={path}
            className="item"
            aria-current={path === file || undefined}
            onClick={() => onFile(path)}
          >
            <Icon />
            <span className="sr">打开 {path}</span>
            <span className="truncate" title={path} aria-hidden="true">
              {path.slice(prefix.length)}
            </span>
            <Delta change={changes.get(path)} />
            {counts.has(path) && (
              <small>
                {counts.get(path)}
                <span className="sr"> 条标注</span>
              </small>
            )}
          </Button>
        )
      })}
    </>
  )
})

export function Toolbar({
  view,
  original,
  file,
  files,
  notes,
  pending,
  side,
  toggle,
  onToggle,
  onFile,
  source,
  onSource,
}: Props) {
  const [folded, setFolded] = useState(false)
  const fold = useRef<HTMLButtonElement>(null)
  /** The pressed button disappears, so hand the focus to its counterpart. */
  function setRail(hidden: boolean) {
    flushSync(() => setFolded(hidden))
    fold.current?.focus()
  }
  const paths = useMemo(
    () => [...new Set([...files, ...(original?.files.map((f) => f.path) ?? [])])],
    [files, original],
  )
  const counts = useMemo(() => {
    const result = new Map<string, number>()
    for (const note of notes ?? []) {
      if (!note.target) continue
      const path = note.target
      result.set(path, (result.get(path) ?? 0) + 1)
    }
    return result
  }, [notes])
  const changes = useMemo(() => {
    const result = new Map<string, string>()
    if (original) {
      const left = new Map(original.files.map((f) => [f.path, f.oid]))
      for (const f of view.files) if (f.oid !== left.get(f.path)) result.set(f.path, left.has(f.path) ? 'M' : 'A')
      for (const f of original.files) if (!files.has(f.path)) result.set(f.path, 'D')
    }
    return result
  }, [view, original, files])
  const [filter, setFilter] = useState('')
  const multi = paths.length > 1
  useLayoutEffect(() => {
    if (!folded) document.querySelector('.rail nav [aria-current]')?.scrollIntoView({ block: 'nearest' })
  }, [file, folded])
  const current = view.files.find((f) => f.path === file)
  const copy = () => copyRef(view.ref, notify)
  return (
    <>
      {multi && (
        <aside className="rail" aria-label="文件" inert={folded}>
          <div className="between">
            <Brand />
            <Tool ref={folded ? undefined : fold} label="收起文件栏" onClick={() => setRail(true)}>
              <PanelLeft />
            </Tool>
          </div>
          <div className="rail-title">
            文件 <small>{paths.length}</small>
          </div>
          <nav className="sliding" aria-label="切换文件">
            <Files paths={paths} file={file} onFile={onFile} counts={counts} changes={changes} />
          </nav>
          {notes && (
            <Button className="rail-copy" onClick={copy}>
              <GitCommitHorizontal />
              {view.ref}
              <Copy className="copy-glyph" />
            </Button>
          )}
        </aside>
      )}
      <header className="toolbar">
        <div className="compact-brand">
          {multi && folded && (
            <Tool ref={fold} label="展开文件栏" onClick={() => setRail(false)}>
              <PanelLeftOpen />
            </Tool>
          )}
          <Brand />
        </div>
        <h1 className="name truncate" title={view.name}>
          {view.name}
        </h1>
        {original ? <Exit view={view} file={file} /> : <VersionMenu view={view} file={file} />}
        {!original &&
          view.versions.length > 0 &&
          view.versions.at(-1)!.version > Number(view.ref.split('@')[1]) && (
            <a className="latest" href={urlFor(`${view.ref.split('@')[0]}@${view.versions.length}`, file)}>
              最新 #{view.versions.length}
            </a>
          )}
        {!original && view.message && (
          <span className="delivery truncate" title={view.message}>
            {view.message}
          </span>
        )}
        <span className="separator" aria-hidden="true">
          /
        </span>
        {multi ? (
          <Picker
            className="file"
            label="切换文件"
            value={file}
            trigger={
              <>
                <span className="truncate" title={file}>
                  {file}
                </span>
                <ChevronDown className="caret" />
              </>
            }
          >
            {paths.length > 16 && (
              <input
                type="search"
                aria-label="筛选文件"
                className="field filter"
                placeholder="查找文件…"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            )}
            {paths
              .filter((path) => path.toLowerCase().includes(filter.toLowerCase()))
              .map((path) => (
                <PickerItem
                  key={path}
                  className="option"
                  aria-current={path === file || undefined}
                  onClick={() => onFile(path)}
                >
                  <span className="truncate" title={path}>
                    {path}
                  </span>
                  <Delta change={changes.get(path)} />
                  {file === path && <Check />}
                </PickerItem>
              ))}
          </Picker>
        ) : (
          <span className="file truncate" title={file}>
            {file}
          </span>
        )}
        <div className="tools">
          {format(file) !== 'text' && hasSource(file) && (
            <div className="view-switch sliding">
              <Tool label="预览" aria-pressed={!source} onClick={() => onSource(false)}>
                <Eye />
              </Tool>
              <Tool label="源码" aria-pressed={source} onClick={() => onSource(true)}>
                <CodeXml />
              </Tool>
            </div>
          )}
          {current && current.size <= webFileLimit && (
            <Picker label="文件操作" className="icon" trigger={<Ellipsis />}>
              {notes && (
                <PickerItem className="option compact-copy" onClick={copy}>
                  <GitCommitHorizontal />
                  复制交付引用
                </PickerItem>
              )}
              {hasSource(file) && (
                <PickerItem
                  className="option"
                  onClick={async () => {
                    try {
                      const text = await queries.fetchQuery(fetchText(view, file, current.oid))
                      await copyRef(text, notify, '已复制原文')
                    } catch {
                      notify('无法读取文件')
                    }
                  }}
                >
                  <Copy />
                  复制原文
                </PickerItem>
              )}
              <PickerItem
                className="option"
                render={<a href={rawUrl(view, file)} download={file.split('/').at(-1)} />}
              >
                <Download />
                下载原文件
              </PickerItem>
            </Picker>
          )}

          {notes && (
            <>
              <Tool
                ref={toggle}
                label="标注"
                aria-label={pending ? `标注 · ${pending} 条待处理` : '标注'}
                aria-pressed={side}
                onClick={onToggle}
              >
                <PanelRight />
                {pending || ''}
              </Tool>
              <Tool label="复制交付引用" onClick={copy}>
                <Copy />
              </Tool>
              <ReviewMenu key={view.ref} view={view} pending={pending} />
            </>
          )}
        </div>
      </header>
    </>
  )
}
