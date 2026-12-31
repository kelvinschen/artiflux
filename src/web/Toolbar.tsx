import { ChevronRight, CodeXml, Copy, Download, Ellipsis, Eye, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { type ReactNode, type Ref, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { type Revision, webFileLimit } from '../core/model.ts'
import { Bubble } from './annotation/Bubble.tsx'
import type { Note } from './annotation/note.ts'
import { Brand } from './Brand.tsx'
import { copyRef, original as fetchText, queries, rawUrl, urlFor } from './client.ts'
import { Files, narrow } from './Files.tsx'
import { format, hasSource } from './format.ts'
import { notify, Picker, PickerItem, Tool } from './ui/index.tsx'
import { About, Exit } from './Versions.tsx'
import './Toolbar.css'

interface Props {
  share: ReactNode
  view: Revision
  original?: Revision
  file: string
  files: ReadonlySet<string>
  /** Open notes in this review. A draft has none. */
  pending?: Note[]
  notice?: { sender?: string; count: number; written: boolean }
  source: boolean
  onSource: (enabled: boolean) => void
  side: boolean
  toggle: Ref<HTMLButtonElement>
  onToggle: () => void
  onFile: (file: string) => void
  /** Show what was said about a file, or a folder when the path ends with a slash. */
  onDiscuss: (path: string) => void
}

export function Toolbar({
  share,
  view,
  original,
  file,
  files,
  pending,
  notice,
  side,
  toggle,
  onToggle,
  onFile,
  onDiscuss,
  source,
  onSource,
}: Props) {
  const [folded, setFolded] = useState(narrow.matches)
  useEffect(() => {
    const follow = () => setFolded(narrow.matches)
    narrow.addEventListener('change', follow)
    return () => narrow.removeEventListener('change', follow)
  }, [])
  const fold = useRef<HTMLButtonElement>(null)
  /** In a small window the pressed button gets covered, so hand the focus to its counterpart. */
  function setRail(hidden: boolean) {
    flushSync(() => setFolded(hidden))
    fold.current?.focus()
  }
  // Over a small window the files cover what they lead to.
  const openFile = useCallback(
    (path: string) => {
      onFile(path)
      if (narrow.matches) setRail(true)
    },
    [onFile],
  )
  const openNotes = useCallback(
    (path: string) => {
      onDiscuss(path)
      if (narrow.matches) setRail(true)
    },
    [onDiscuss],
  )
  const paths = useMemo(
    () => [...new Set([...files, ...(original?.files.map((f) => f.path) ?? [])])],
    [files, original],
  )
  const multi = paths.length > 1
  const name = file.lastIndexOf('/') + 1
  const current = view.files.find((f) => f.path === file)
  const back = !original && Number(new URLSearchParams(location.search).get('return'))
  const verb = notice?.written ? '回复了' : '解决了'
  const prompt = notice && `${notice.sender ?? '有人'} ${verb} ${notice.count} 条标注`
  return (
    <>
      {multi && (
        <>
          <div aria-hidden className="shade" hidden={folded} onClick={() => setRail(true)} />
          <Files
            view={view}
            original={original}
            file={file}
            files={files}
            paths={paths}
            pending={pending}
            folded={folded}
            fold={folded ? undefined : fold}
            onFold={() => setRail(true)}
            onFile={openFile}
            onDiscuss={openNotes}
          />
        </>
      )}
      <header className="toolbar">
        <div className="compact-brand">
          {multi && (
            <Tool
              ref={folded ? fold : undefined}
              label={folded ? '展开文件栏' : '收起文件栏'}
              onClick={() => setRail(!folded)}
            >
              {folded ? <PanelLeftOpen /> : <PanelLeftClose />}
            </Tool>
          )}
          <Brand />
        </div>
        <div className="place">
          {!(multi && !folded) && (
            <>
              <About view={view} original={original} file={file} />
              <span className="separator" aria-hidden="true">
                /
              </span>
            </>
          )}
          {original && <Exit view={view} file={file} />}
          {back && view.versions[back - 1] ? (
            <a className="back-version" href={urlFor(`${view.ref.split('/')[0]}/v${back}`, file)}>
              返回 v{back}
            </a>
          ) : null}
          <span className="file truncate" title={file}>
            <span>{file.slice(0, name)}</span>
            {file.slice(name)}
          </span>
        </div>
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
          {share}
          {pending && (
            <Tool
              ref={toggle}
              className={notice ? 'talk arriving' : 'talk'}
              label={prompt ?? (pending.length ? `标注 · ${pending.length} 条未解决` : '标注')}
              hint={notice ? null : '标注'}
              aria-pressed={side}
              onClick={onToggle}
            >
              <Bubble notes={pending} />
              <AnimatePresence>
                {notice && (
                  <m.span
                    className="reply-tip"
                    role="status"
                    initial={{ opacity: 0, y: -10, scale: 0.65 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{
                      type: 'spring',
                      visualDuration: 0.28,
                      bounce: 0.4,
                      opacity: { duration: 0.14 },
                    }}
                    exit={{ opacity: 0, y: -6, scale: 0.88, transition: { duration: 0.16, ease: 'easeIn' } }}
                  >
                    <span className="truncate">{notice.sender ?? '有人'}</span>
                    {verb} <b key={notice.count}>{notice.count}</b> 条标注
                    <ChevronRight />
                  </m.span>
                )}
              </AnimatePresence>
            </Tool>
          )}
        </div>
      </header>
    </>
  )
}
