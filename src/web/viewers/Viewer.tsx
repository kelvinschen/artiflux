import { useQuery } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { lazy, type ReactNode, Suspense, useState } from 'react'
import { lineFileLimit, webFileLimit } from '../../core/model.ts'
import type { Result, Surface } from '../annotation/surface.ts'
import { contentUrl, original, rawUrl } from '../client.ts'
import { format } from '../format.ts'
import { Frame } from './Frame.tsx'
import { Sound, Video } from './Media.tsx'
import { Picture } from './Picture.tsx'
import { Source, TextReview } from './TextReview.tsx'
import './Reader.css'

const Data = lazy(() => import('./Data.tsx'))
const Document = lazy(() => import('./Markdown.tsx'))

interface Props {
  surface: Surface
  source: boolean
  comparing: boolean
  hash?: string
  onFile: (file: string, place?: { hash?: string }) => void
  onResult: (result: Result) => void
}
function Unavailable({ surface: s, label }: { surface: Surface; label: string }) {
  return (
    <div className="empty">
      {label}
      <a className="download" download href={rawUrl(s.view, s.file)}>
        <Download />
        下载原文件
      </a>
    </div>
  )
}

function TextFile({ surface: s, source, onFile, hash }: Props) {
  const { file, view } = s
  const record = view.files.find((f) => f.path === file)!
  const { data, error } = useQuery(original(view, file, record.oid))
  if (error) return <Unavailable surface={s} label={error.message} />
  if (data === undefined) return <p className="empty waiting">读取中…</p>
  if (data.includes('\0')) return <Unavailable surface={s} label="二进制文件" />
  if (record.size > lineFileLimit) return <pre className="raw-text">{data}</pre>
  if (!source && format(file) === 'data') return <Data surface={s} text={data} />
  return (
    <TextReview surface={s} source={source}>
      {source ? (
        <Source text={data} file={file} />
      ) : (
        <Document
          text={data}
          file={file}
          content={view.content}
          assets={view.ref.startsWith('draft:') ? view.files : undefined}
          onFile={onFile}
          hash={hash}
        />
      )}
    </TextReview>
  )
}

// Mount on first visit. Each tab keeps its own scroll, filters and live HTML form state.
function Tab({ active, children }: { active: boolean; children: ReactNode }) {
  const [visited, setVisited] = useState(active)
  if (!visited && active) setVisited(true)
  return (
    (active || visited) && (
      <div className="preview" hidden={!active}>
        {children}
      </div>
    )
  )
}

export function Viewer(props: Props) {
  const { surface: s, source } = props
  const kind = format(s.file)
  const record = s.view.files.find((f) => f.path === s.file)
  if (!record) return <p className="empty">{s.mode === 'original' ? '原版' : '本版'}没有此文件</p>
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
  if (kind === 'text') return props.comparing ? null : <TextFile {...props} source />
  const hidden = { ...s, mark: false, selection: undefined, pins: [], focus: undefined }
  const preview = source ? hidden : s
  return (
    <Suspense fallback={<div className="empty waiting">读取中…</div>}>
      <Tab active={!source}>
        {kind === 'html' ? (
          <Frame surface={preview} onResult={props.onResult} onFile={props.onFile} />
        ) : kind === 'image' ? (
          <Picture key={record.oid} surface={preview} src={mediaUrl()} />
        ) : (
          <TextFile {...props} source={false} surface={preview} />
        )}
      </Tab>
      {!props.comparing && (
        <Tab active={source}>
          <TextFile key={s.file} {...props} source surface={source ? s : hidden} />
        </Tab>
      )}
    </Suspense>
  )
}
