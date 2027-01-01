import { Popover } from '@base-ui/react/popover'
import { useMutation, useQuery } from '@tanstack/react-query'
import { DetailedError } from 'hono/client'
import { ArrowUpRight, Check, ChevronDown, Info, LoaderCircle, Share2, UsersRound } from 'lucide-react'
import * as m from 'motion/react-m'
import { useEffect, useRef, useState } from 'react'
import { namePattern } from '../core/model.ts'
import { copyRef, copyText, errorMessage, identity, queries, share, urlFor } from './client.ts'
import { Button, Dialog, notify, Tool } from './ui/index.tsx'
import { hold, quick, space } from './ui/tokens.ts'
import type { Delivery } from './useDelivery.ts'
import './Share.css'

type Props = { view: Delivery; open: boolean; setOpen: (open: boolean) => void }

export function Share({ view, ...dialog }: Props) {
  const me = useQuery(identity).data
  if (me?.shared)
    return (
      <Tool label="复制团队链接" onClick={() => copyRef(urlFor(view.ref.split('/')[0]), notify, '已复制团队链接')}>
        <Share2 />
      </Tool>
    )
  if (!me?.servers.length) return null
  return <ShareDialog view={view} servers={me.servers} {...dialog} />
}

type Plan = Extract<Awaited<ReturnType<typeof share>>, { shared: false }>

function Scope({ plan }: { plan?: Plan }) {
  return (
    <Popover.Root>
      <Popover.Trigger className="scope-trigger" openOnHover delay={250} disabled={!plan}>
        <Info /> 分享范围
      </Popover.Trigger>
      {plan && (
        <Popover.Portal>
          <Popover.Positioner
            className="share-popover"
            side="top"
            sideOffset={space(10)}
            align="end"
            collisionPadding={space(12)}
            collisionAvoidance={{ side: 'none' }}
          >
            <Popover.Popup className="options share-scope" aria-label="分享范围">
              <strong>
                {plan.versions} 个版本 · {plan.annotations} 条标注 · {plan.results} 个页面结果
              </strong>
              <p>工作稿和暂存标注留在本机。</p>
              <p>团队链接</p>
              <code>{plan.url}</code>
              <p>历史文件 · {plan.files.length}（含已删除）</p>
              <pre>{plan.files.join('\n')}</pre>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      )}
    </Popover.Root>
  )
}

function ShareDialog({ view, servers, open, setOpen }: Props & { servers: string[] }) {
  const [server, setServer] = useState(servers[0])
  const [draft, setDraft] = useState<string>()
  const [as, setAs] = useState<string>()
  const field = useRef<HTMLInputElement>(null)
  const name = view.ref.split('/')[0]
  const request = { id: view.id, server, as }
  const queryKey = ['share', request, view.versions.length, view.feedback]
  const changed = draft !== undefined && draft !== (as ?? name)
  const invalid = draft !== undefined && !namePattern.test(draft)
  useEffect(() => {
    if (!changed || invalid) return
    const timer = window.setTimeout(() => setAs(draft), 320)
    return () => window.clearTimeout(timer)
  }, [changed, draft, invalid])
  const preview = useQuery({
    queryKey,
    queryFn: () => share(request),
    enabled: open && !changed,
    staleTime: Infinity,
    placeholderData: (last) =>
      last && !last.shared && last.server === server && last.name === (as ?? name) ? last : undefined,
  })
  const send = useMutation({
    mutationFn: async () => {
      const { url } = await share({ ...request, yes: true })
      return { url, copied: await copyText(url) }
    },
    onError: () => queries.invalidateQueries({ queryKey, refetchType: 'none' }),
  })
  const copied = send.data?.copied
  const manual = send.data && !copied ? send.data.url : undefined
  const error = changed ? null : (send.error ?? preview.error)
  const code = error instanceof DetailedError && error.detail?.data?.error?.code
  const taken = code === 'NAME_TAKEN'
  const retry = error && !taken
  const rename = taken || draft !== undefined
  const checking = preview.isFetching || changed
  const busy = send.isPending || (checking && !invalid)
  const plan = !changed && !error && !preview.data?.shared ? preview.data : undefined
  useEffect(() => {
    if (manual || (taken && field.current !== document.activeElement)) field.current?.select()
  }, [taken, manual])
  function reset() {
    send.reset()
    setDraft(undefined)
    setAs(undefined)
  }
  function finish() {
    if (send.isSuccess || preview.data?.shared) void queries.invalidateQueries({ queryKey: ['head'] })
    setOpen(false)
    reset()
  }
  return (
    <>
      <Tool label="分享到团队" onClick={() => setOpen(true)} disabled={copied}>
        <Share2 />
      </Tool>
      <Dialog
        label={manual ? '已分享到团队' : '分享到团队'}
        open={open && !copied && !preview.data?.shared}
        busy={send.isPending}
        onClose={() => setOpen(false)}
        onClosed={copied ? undefined : finish}
      >
        {manual ? (
          <div className="sharing">
            <h2>已分享到团队</h2>
            <p>未能自动复制，请手动复制团队链接。</p>
            <input
              className="field"
              aria-label="团队链接"
              ref={field}
              value={manual}
              readOnly
              onFocus={(e) => e.target.select()}
            />
            <div className="actions">
              <Dialog.Close className="primary">完成</Dialog.Close>
            </div>
          </div>
        ) : (
          <form
            className="sharing"
            onSubmit={(event) => {
              event.preventDefault()
              if (plan && !checking) send.mutate()
              else if (retry) {
                send.reset()
                void preview.refetch()
              }
            }}
          >
            <div className="between">
              <h2>分享到团队</h2>
              <Scope plan={plan} />
            </div>
            <div className="share-artifact">
              <span className="share-pages" aria-hidden="true">
                <i />
              </span>
              {rename ? (
                <input
                  className="field"
                  ref={field}
                  aria-label="新名称"
                  aria-describedby="name-hint"
                  aria-invalid={invalid || taken}
                  value={draft ?? name}
                  maxLength={255}
                  disabled={send.isPending}
                  onChange={(e) => {
                    send.reset()
                    setDraft(e.target.value)
                  }}
                />
              ) : (
                <strong className="truncate" title={view.name}>
                  {view.name}
                </strong>
              )}
              <div className="between">
                <div className="share-team" title={server}>
                  <UsersRound />
                  <span className="truncate">{new URL(server).host}</span>
                  {servers.length > 1 && (
                    <>
                      <ChevronDown />
                      <select
                        aria-label="团队服务器"
                        value={server}
                        disabled={send.isPending}
                        onChange={(e) => {
                          reset()
                          setServer(e.target.value)
                        }}
                      >
                        {servers.map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    </>
                  )}
                </div>

                {rename && (
                  <span id="name-hint" aria-live="polite">
                    {taken ? '名称已被占用' : invalid ? '限 a–z、0–9、-' : '本机同步改名'}
                  </span>
                )}
              </div>
            </div>
            {retry ? (
              <p role="alert">
                {code === 'UNREACHABLE'
                  ? '暂时连不上团队服务器，请稍后重试。'
                  : code === 'UNAUTHORIZED'
                    ? '团队登录已失效，请用 artiflux login 重新登录。'
                    : errorMessage(error)}
              </p>
            ) : (
              <p>所有成员可查看全部版本、反馈和后续交付。</p>
            )}
            <div className="actions">
              <Dialog.Close disabled={send.isPending}>取消</Dialog.Close>
              <Button
                className="primary"
                type="submit"
                aria-busy={busy}
                disabled={busy || (!plan && !retry) || send.isSuccess}
              >
                {retry ? '重试' : '分享'}
                {busy ? <LoaderCircle className="share-spinner" /> : <ArrowUpRight />}
              </Button>
            </div>
          </form>
        )}
      </Dialog>
      {copied && (
        <m.div
          className="share-copied"
          role="status"
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: [0, 1, 1, 0], y: [-6, 0, 0, -4] }}
          transition={{ ...quick, duration: 2 * hold, times: [0, 0.14, 0.88, 1] }}
          onAnimationComplete={finish}
        >
          <Check /> 团队链接已复制
        </m.div>
      )}
    </>
  )
}
