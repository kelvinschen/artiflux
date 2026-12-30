import { useQuery } from '@tanstack/react-query'
import { ArrowRight } from 'lucide-react'
import type { CSSProperties } from 'react'
import { Brand } from './Brand.tsx'
import { errorMessage, identity, recent, signOut, urlFor } from './client.ts'
import { when } from './format.ts'
import { Button, notify } from './ui/index.tsx'
import './Recent.css'

/** The deliveries of this store, newest first. */
export function Recent() {
  const { data, error } = useQuery(recent)
  const me = useQuery(identity).data
  return (
    <main className="recent">
      <div className="between">
        <Brand />
        {me?.shared && (
          <div className="account">
            {me.name}
            <Button
              className="icon"
              onClick={() =>
                signOut().then(
                  () => location.reload(),
                  (error) => notify(errorMessage(error)),
                )
              }
            >
              退出
            </Button>
          </div>
        )}
      </div>
      <h1>最近交付</h1>
      {error && <p role="alert">{errorMessage(error)}</p>}
      {!!data?.artifacts.length && (
        <ul className="deliveries">
          {data.artifacts.map((item, i) => (
            <li key={item.id} style={{ '--i': Math.min(i, 10) } as CSSProperties}>
              <a className="recent-item" href={urlFor(item.latest_ref)}>
                <strong className="truncate" title={item.name}>
                  {item.name}
                </strong>
                <ArrowRight className="go" />
                <span className="message truncate">{item.message}</span>
                <span className="recent-state">
                  {item.open_annotations > 0 && <b>{item.open_annotations} 条未解决</b>}
                  <span>{item.author}</span>
                  <span>{when(item.created_at)}</span>
                  <code>{item.latest_ref}</code>
                </span>
                {item.working_directory && (
                  <span className="path truncate" dir="rtl" title={item.working_directory}>
                    <bdi dir="ltr">{item.working_directory}</bdi>
                  </span>
                )}
              </a>
            </li>
          ))}
        </ul>
      )}
      {data?.artifacts.length === 0 && (
        <p className="deliveries empty">
          还没有交付。让 Agent 执行 <code>artiflux deliver 目录</code>，第一版就会出现在这里。
        </p>
      )}
    </main>
  )
}
