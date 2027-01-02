import { useQuery } from '@tanstack/react-query'
import { Check, ChevronDown, Link2 } from 'lucide-react'
import { useState } from 'react'
import type { Revision } from '../core/model.ts'
import { copyRef, errorMessage, historyFor, urlFor } from './client.ts'
import { when } from './format.ts'
import { notify, Picker, PickerItem, Tool } from './ui/index.tsx'
import './Versions.css'

interface Props {
  view: Revision
  onVersion: (version: number, latest: boolean) => void
}

function Versions({ view, onVersion }: Props) {
  const [id, number] = view.ref.split('/v')
  const { data, error } = useQuery(historyFor(id))
  const [expanded, setExpanded] = useState<number>()
  const versions = data && data.versions.length > view.versions.length ? data.versions : view.versions
  return (
    <>
      <div className="versions-title">版本历史</div>
      {error && <p role="alert">{errorMessage(error)}</p>}
      {versions.toReversed().map(({ version, message, created_at }) => {
        const [summary, ...body] = message.split('\n')
        const selected = Number(number) === version
        const latest = version === versions.length
        return (
          <section className="version-entry" key={version} data-selected={selected || undefined}>
            <div>
              <PickerItem
                className="option"
                aria-current={selected || undefined}
                onClick={() => {
                  if (!selected) onVersion(version, false)
                }}
              >
                <span className="line">
                  <code>v{version}</code>
                  {latest && <small>最新</small>}
                  <time dateTime={created_at} title={new Date(created_at).toLocaleString('zh-CN')}>
                    {when(created_at)}
                  </time>
                  {selected && <Check aria-label="当前版本" />}
                </span>
                {summary && <span className="summary">{summary}</span>}
              </PickerItem>
              {!!body.length && (
                <Tool
                  label={`v${version} 交付说明`}
                  aria-expanded={expanded === version}
                  onClick={() => setExpanded(expanded === version ? undefined : version)}
                >
                  <ChevronDown />
                </Tool>
              )}
            </div>
            {expanded === version && <p>{body.join('\n').trim()}</p>}
          </section>
        )
      })}
      <PickerItem
        className="option copy-ref"
        onClick={() => copyRef(urlFor(view.ref), notify, '已复制此版本链接')}
      >
        <Link2 />
        复制此版本链接 <code>v{number}</code>
      </PickerItem>
    </>
  )
}

export function About({ view, onVersion }: Props) {
  const number = view.ref.split('/v')[1]
  const latest = view.versions.length
  return (
    <div className="about">
      <h1 className="name truncate" title={view.name}>
        {view.name}
      </h1>
      <div className="edition">
        {number ? (
          <Picker
            label="切换版本"
            value={`v${number}`}
            className="version"
            trigger={
              <>
                <code>v{number}</code>
                <ChevronDown className="caret" />
              </>
            }
          >
            <Versions view={view} onVersion={onVersion} />
          </Picker>
        ) : (
          <span className="version">工作稿</span>
        )}
        {latest > Number(number) && (
          <button
            type="button"
            className="latest"
            aria-label={`回到最新 v${latest}`}
            onClick={() => onVersion(latest, true)}
          >
            最新 v{latest} · 查看
          </button>
        )}
      </div>
    </div>
  )
}
