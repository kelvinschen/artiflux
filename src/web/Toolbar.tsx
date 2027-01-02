import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ChevronRight, Download, Ellipsis, Link2, Trash2 } from 'lucide-react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import type { ReactNode, Ref } from 'react'
import { format, type Revision, webFileLimit } from '../core/model.ts'
import { Bubble } from './annotation/Bubble.tsx'
import { Brand } from './Brand.tsx'
import { copyRef, identity, rawUrl, urlFor } from './client.ts'
import { notify, Picker, PickerItem, Tool } from './ui/index.tsx'
import { pop, quick } from './ui/tokens.ts'
import { About } from './Versions.tsx'
import './Toolbar.css'

interface Props {
  share: ReactNode
  view: Revision
  file: string
  pending?: number
  notice?: { sender?: string; count: number; written: boolean }
  side: boolean
  toggle: Ref<HTMLButtonElement>
  onToggle: () => void
  onRemove?: () => void
  onVersion: (version: number, latest: boolean) => void
  back?: { label: string; run: () => void }
}

export function Toolbar({
  share,
  view,
  file,
  pending,
  notice,
  side,
  toggle,
  onToggle,
  onVersion,
  back,
  onRemove,
}: Props) {
  const team = useQuery(identity).data?.shared
  const current = view.files.find((f) => f.path === file)
  const kind = format(file)
  const download = current && current.size <= webFileLimit && kind !== 'html' && kind !== 'canvas'
  const linked = current && !view.views.some((v) => v.path === file)
  const verb = notice?.written ? '回复了' : '解决了'
  const prompt = notice && `${notice.sender ?? '有人'} ${verb} ${notice.count} 条标注`
  return (
    <header className="toolbar">
      <Brand />
      <div className="place">
        <About view={view} onVersion={onVersion} />
        {(back || linked) && (
          <div className="breadcrumb">
            {back && (
              <button type="button" className="back" onClick={back.run}>
                <ArrowLeft />
                <span className="truncate">{back.label}</span>
              </button>
            )}
            {linked && (
              <span className="file truncate" title={file}>
                {file.split('/').at(-1)}
              </span>
            )}
          </div>
        )}
      </div>
      <div className="tools">
        {(pending !== undefined || download || onRemove) && (
          <Picker label="作品操作" className="icon" trigger={<Ellipsis />}>
            {pending !== undefined && (
              <PickerItem
                className="option"
                onClick={() => copyRef(urlFor(view.ref.split('/')[0]), notify, '已复制作品链接')}
              >
                <Link2 />
                复制链接
              </PickerItem>
            )}
            {download && (
              <PickerItem
                className="option"
                render={<a href={rawUrl(view, file)} download={file.split('/').at(-1)} />}
              >
                <Download />
                下载
              </PickerItem>
            )}
            {onRemove && (
              <PickerItem
                className="option remove"
                title={team ? '删除共享作品后，团队成员将无法访问' : undefined}
                onClick={onRemove}
              >
                <Trash2 />
                删除
              </PickerItem>
            )}
          </Picker>
        )}
        {share}
        {pending !== undefined && (
          <Tool
            ref={toggle}
            className={notice ? 'talk arriving' : 'talk'}
            label={prompt ?? (pending ? `标注 · ${pending} 条未解决` : '标注')}
            hint={notice ? null : '标注'}
            aria-pressed={side}
            onClick={onToggle}
          >
            <Bubble length={pending} />
            <AnimatePresence>
              {notice && (
                <m.span
                  className="reply-tip"
                  role="status"
                  initial={{ opacity: 0, y: -10, scale: 0.65 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ ...pop, opacity: quick }}
                  exit={{ opacity: 0, y: -6, scale: 0.88, transition: quick }}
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
  )
}
