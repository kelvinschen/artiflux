import { useQuery } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { lazy, Suspense } from 'react'
import { format, lineFileLimit, webFileLimit } from '../../core/model.ts'
import { contentUrl } from '../../core/refs.ts'
import type { Surface } from '../annotation/surface.ts'
import { original, rawUrl } from '../client.ts'
import type { OpenFile } from '../useDelivery.ts'
import { Frame } from './Frame.tsx'
import { Sound, Video } from './Media.tsx'
import { Picture } from './Picture.tsx'
import { Lines, TextReview } from './TextReview.tsx'
import './Reader.css'

const Data = lazy(() => import('./Data.tsx'))
const Document = lazy(() => import('./Markdown.tsx'))

interface Props {
  surface: Surface
  hash?: string
  search?: string
  onFile: OpenFile
}
function Unavailable({ surface: s, label }: { surface: Surface; label: string }) {
  return (
    <div className="empty">
      {label}
      {!s.canvas && (
        <a className="download" download href={rawUrl(s.view, s.file)}>
          <Download />
          下载原文件
        </a>
      )}
    </div>
  )
}

function TextFile({ surface: s, onFile, hash }: Props) {
  const { file, view } = s
  const record = view.files.find((f) => f.path === file)!
  const { data, error } = useQuery(original(view, file, record.oid))
  if (error) return <Unavailable surface={s} label={error.message} />
  if (data === undefined) return <p className="empty waiting">读取中…</p>
  if (data.includes('\0')) return <Unavailable surface={s} label="二进制文件" />
  if (record.size > lineFileLimit) return <pre className="raw-text">{data}</pre>
  if (format(file) === 'data') return <Data surface={s} text={data} />
  return (
    <TextReview surface={s} lines={format(file) === 'text'}>
      {format(file) === 'text' ? (
        <Lines text={data} />
      ) : (
        <Document
          text={data}
          embedded={!!s.canvas}
          file={file}
          view={view}
          onFile={onFile}
          hash={s.scroll ? undefined : hash}
        />
      )}
    </TextReview>
  )
}

export function Viewer(props: Props) {
  const s = props.surface
  const kind = format(s.file)
  const record = s.view.files.find((f) => f.path === s.file)
  if (!record) return <div className="empty">工作稿中已没有此文件</div>
  if (record.size > webFileLimit)
    return (
      <div className="empty">
        文件超过 32 MiB
        {s.view.ref.startsWith('draft:') ? (
          '，请查看工作目录中的原件'
        ) : (
          <>
            ，可通过 CLI 读取原件
            <pre>
              artiflux show {s.view.ref} {JSON.stringify(s.file)}
            </pre>
          </>
        )}
      </div>
    )
  const mediaUrl = () => contentUrl(s.view, s.file) + (s.view.ref.startsWith('draft:') ? `?v=${record.oid}` : '')
  if (kind === 'video') return <Video key={record.oid} surface={s} src={mediaUrl()} />
  if (kind === 'audio') return <Sound key={record.oid} surface={s} src={mediaUrl()} size={record.size} />
  if (kind === 'binary') return <Unavailable surface={s} label="暂不支持预览此格式" />
  if (kind === 'html') return <Frame surface={s} hash={props.hash} search={props.search} onFile={props.onFile} />
  if (kind === 'image') return <Picture key={record.oid} surface={s} src={mediaUrl()} />
  return (
    <Suspense fallback={<div className="empty waiting">读取中…</div>}>
      <TextFile {...props} />
    </Suspense>
  )
}
