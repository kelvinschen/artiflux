import { Popover } from '@base-ui/react/popover'
import { useQuery } from '@tanstack/react-query'
import { Check, ChevronDown, FileDiff, GitCommitHorizontal, Info, ListFilter, X } from 'lucide-react'
import { useState } from 'react'
import type { Revision, Version } from '../core/model.ts'
import { copyRef, errorMessage, historyFor, urlFor } from './client.ts'
import { notify, Picker, PickerItem, Tool } from './ui/index.tsx'
import { space } from './ui/tokens.ts'
import './Versions.css'

type Props = { view: Revision; file: string; left?: Revision; right?: Revision }
type Entry = Version & { changes: { path: string; status: string }[] }

function InfoTip({ entry }: { entry?: Entry }) {
  const [truncated, set] = useState(false)
  return (
    <Popover.Root>
      <Popover.Trigger
        className="icon"
        aria-label={entry ? `版本 #${entry.version} 详情` : '工作稿说明'}
        openOnHover
        delay={260}
        onPointerEnter={(e) => {
          const label = e.currentTarget.parentElement?.querySelector('.message')
          set(!!label && label.scrollWidth > label.clientWidth)
        }}
      >
        <Info />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" sideOffset={space(5)} align="end" collisionPadding={space(10)}>
          <Popover.Popup className="version-tip">
            {entry ? (
              <>
                <time>
                  {entry.author} · {new Date(entry.created_at).toLocaleString('zh-CN', { hour12: false })}
                </time>
                {truncated && <p>{entry.message}</p>}
                {entry.changes.map((change) => (
                  <div key={change.path}>
                    <code>{change.status}</code>
                    {change.path}
                  </div>
                ))}
              </>
            ) : (
              '随文件更新，不支持标注'
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

function Versions({ view, file, left, right }: Props) {
  const [id, number] = view.ref.replace(/^draft:/, '').split('/v')
  const { data, error } = useQuery(historyFor(id))
  const [filter, set] = useState(false)
  const compare = left || right
  const versions = (data?.versions ?? view.versions.map((v) => ({ ...v, changes: [] })))
    .toReversed()
    .filter((v) => !filter || v.changes.some((c) => c.path === file))
  const selected = Number(number)
  const from = new URL(location.href)
  function url(version: number, base?: number) {
    const next = new URL(urlFor(`${id}/v${version}`, file, undefined, base))
    if (base)
      next.searchParams.set('return', from.searchParams.get('return') ?? right?.ref.split('/v')[1] ?? number)
    if (from.searchParams.has('source')) next.searchParams.set('source', '1')
    return next.href
  }
  return (
    <>
      <div className="versions-title">
        版本历史
        <Tool
          label={filter ? '显示全部版本' : '过滤当前文件'}
          aria-pressed={filter}
          onClick={() => set((v) => !v)}
        >
          <ListFilter />
        </Tool>
      </div>
      {error && <p role="alert">{errorMessage(error)}</p>}
      {!compare && data?.draft && (
        <div className="version-entry live">
          <a
            className="option"
            href={`/preview/${id}?file=${encodeURIComponent(file)}`}
            aria-current={!number || undefined}
          >
            <i />
            Agent 工作稿{!number && <Check />}
          </a>
          <InfoTip />
        </div>
      )}
      {versions.map((entry) => {
        const n = entry.version
        const other = compare && Number(compare.ref.split('/v')[1])
        const disabled = other === n || selected === n
        return (
          <div className="version-entry" data-selected={selected === n || undefined} key={n}>
            <a
              className="option"
              aria-current={selected === n || undefined}
              aria-disabled={other === n || undefined}
              href={
                disabled
                  ? undefined
                  : right
                    ? url(Number(right.ref.split('/v')[1]), n)
                    : url(n, left ? Number(left.ref.split('/v')[1]) : undefined)
              }
            >
              <code>#{n}</code>
              <span className="message truncate">{entry.message}</span>
              {selected === n && <Check />}
            </a>
            {!disabled && !compare && number && (
              <Tool label="与当前版本对比" render={<a href={url(selected, n)} />}>
                <FileDiff />
              </Tool>
            )}
            <InfoTip entry={entry} />
          </div>
        )
      })}
      {data && !versions.length && <p className="empty">{filter ? '当前文件没有改动记录' : '尚未交付'}</p>}
      {number && (
        <PickerItem className="option copy-ref" onClick={() => copyRef(view.ref, notify)}>
          <GitCommitHorizontal />
          复制引用 <code>{view.ref}</code>
        </PickerItem>
      )}
    </>
  )
}

export function VersionMenu(props: Props) {
  const { view, left, right } = props
  const number = view.ref.split('/v')[1]
  const shown = number ? `#${number}` : 'Agent 工作稿'
  return (
    <Picker
      label={left ? '切换右侧版本' : right ? '切换左侧版本' : '切换版本'}
      value={shown}
      className="version"
      trigger={
        <>
          <code>{shown}</code>
          <span className="message truncate" title={view.message}>
            {view.message}
          </span>
          <ChevronDown className="caret" />
        </>
      }
    >
      <Versions {...props} />
    </Picker>
  )
}

/** Which Artifact this is, and which delivery of it. */
export function About({ view, original, file }: Pick<Props, 'view' | 'file'> & { original?: Revision }) {
  const [id, number] = view.ref.split('/v')
  const latest = view.versions.length
  return (
    <div className="about">
      <h1 className="name truncate" title={view.name}>
        {view.name}
      </h1>
      {!original && (
        <div className="edition">
          <VersionMenu view={view} file={file} />
          {latest > Number(number) && (
            <a className="latest" href={urlFor(`${id}/v${latest}`, file)}>
              最新 #{latest}
            </a>
          )}
        </div>
      )}
    </div>
  )
}

export function Exit({ view, file }: Props) {
  const back = Number(new URLSearchParams(location.search).get('return'))
  return (
    <Tool
      label="退出对比"
      className="exit"
      render={
        <a
          href={urlFor(
            view.versions[back - 1] ? `${view.ref.split('/v')[0]}/v${back}` : view.ref,
            (!back || back === Number(view.ref.split('/v')[1])) && view.files.some((f) => f.path === file)
              ? file
              : undefined,
          )}
        />
      }
    >
      <X />
      退出对比
    </Tool>
  )
}
