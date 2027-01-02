import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowDownWideNarrow, Check, ChevronDown, Pin, RotateCcw, Search, Trash2 } from 'lucide-react'
import { type CSSProperties, useRef, useState } from 'react'
import { Brand } from './Brand.tsx'
import { errorMessage, identity, pin, queries, recent, signOut, urlFor } from './client.ts'
import { when } from './format.ts'
import { move } from './trash.ts'
import { Button, notify, Picker, PickerItem, Tool } from './ui/index.tsx'
import './Recent.css'

function bytes(n: number) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`
  return `${(n / 1024 / 1024).toFixed(1)} MiB`
}

export function Recent() {
  const me = useQuery(identity).data!
  const [query, search] = useState('')
  const [size, sort] = useState(false)
  const [trash, showTrash] = useState(false)
  const [all, expand] = useState(false)
  const [selection, select] = useState<Set<string>>()
  const last = useRef<string>(undefined)
  const { data, error } = useQuery(
    recent({
      q: query.trim() || undefined,
      size: size ? '1' : undefined,
      trash: trash ? '1' : undefined,
      all: all ? '1' : undefined,
    }),
  )
  const pinning = useMutation({
    mutationFn: ({ id, pinned }: { id: string; pinned: boolean }) => pin(id, !pinned),
    onSuccess: () => queries.invalidateQueries({ queryKey: ['recent'] }),
    onError: (error) => notify(errorMessage(error)),
  })
  const action = useMutation({
    mutationFn: (ids: string[]) => move(ids, trash),
    onSuccess: (done, ids) => {
      const failed = ids.filter((id) => !done.includes(id))
      if (selection) select(failed.length ? new Set(failed) : undefined)
    },
  })
  const items = data?.artifacts ?? []
  const allowed = items.filter((item) => item.manageable).map((item) => item.id)
  const selected = allowed.filter((id) => selection?.has(id))
  function choose(id: string, shift: boolean) {
    const checked = !selection?.has(id)
    const from = shift && last.current ? allowed.indexOf(last.current) : -1
    const to = allowed.indexOf(id)
    const range = from < 0 ? [id] : allowed.slice(Math.min(from, to), Math.max(from, to) + 1)
    const next = new Set(selection)
    for (const id of range) checked ? next.add(id) : next.delete(id)
    last.current = id
    select(next)
  }
  const sortLabel = size ? '空间占用' : trash ? '删除时间' : '交付时间'
  const team = me.shared || items.some((item) => item.server && selection?.has(item.id))
  return (
    <main className="recent">
      <div className="between">
        <Brand />
        <div className="account">
          {me.shared && (
            <>
              {me.name}
              {!me.sso && (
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
              )}
            </>
          )}
          {(data?.manage || trash) && (
            <Button
              className="text-action"
              onClick={() => {
                showTrash(!trash)
                search('')
                expand(false)
                sort(false)
                select(undefined)
              }}
            >
              {trash ? (
                '返回最近交付'
              ) : (
                <>
                  <Trash2 />
                  回收站
                </>
              )}
            </Button>
          )}
        </div>
      </div>
      <div className="between library-title">
        <h1>{trash ? '回收站' : query.trim() ? '搜索结果' : all || size ? '全部交付' : '最近交付'}</h1>
        <div className="tools">
          <Picker
            label="排序"
            value={sortLabel}
            className="text-action"
            trigger={
              <>
                <ArrowDownWideNarrow />
                {sortLabel}
                <ChevronDown />
              </>
            }
          >
            <PickerItem className="option" onClick={() => sort(false)}>
              {trash ? '删除时间' : '交付时间'}
              {!size && <Check />}
            </PickerItem>
            <PickerItem className="option" onClick={() => sort(true)}>
              空间占用{size && <Check />}
            </PickerItem>
          </Picker>
          {(selection || (data?.manage && allowed.length > 0)) && (
            <Button
              className="text-action"
              onClick={() => {
                last.current = undefined
                select(selection ? undefined : new Set())
              }}
            >
              {selection ? '取消' : '选择'}
            </Button>
          )}
        </div>
      </div>
      {trash && <p className="hint-line">删除后 30 天内可以恢复，工作目录始终保留。</p>}
      <label className="library-search">
        <Search />
        <input
          type="search"
          value={query}
          aria-label="搜索作品"
          placeholder="搜索所有作品"
          onChange={(e) => {
            search(e.target.value)
            if (selection) select(new Set())
            last.current = undefined
          }}
        />
      </label>
      {selection && (
        <div className="between batch-actions">
          <Button
            className="text-action"
            onClick={() => select(new Set(selected.length === allowed.length ? [] : allowed))}
          >
            {allowed.length && selected.length === allowed.length ? '取消全选' : '全选当前列表'}
          </Button>
          <span>已选 {selected.length} 份</span>
          <Button
            className="primary"
            disabled={!selected.length || action.isPending}
            onClick={() => action.mutate(selected)}
          >
            {trash ? '恢复' : '删除'}所选
          </Button>
          {team && !trash && <small>共享作品删除后，团队成员将无法访问。</small>}
        </div>
      )}
      {error && <p role="alert">{errorMessage(error)}</p>}
      {!!items.length && (
        <ul className="deliveries">
          {items.map((item, i) => {
            const { id, title, server, pinned, deleted_at } = item
            const shared = !!server || me.shared
            const controls = data?.manage && item.manageable
            const summary = (
              <>
                <strong className="truncate" title={item.name}>
                  {pinned && !trash && <Pin />}
                  {title}
                </strong>
                <span className="recent-state">
                  {item.latest_ref && <code>{item.latest_ref.split('/')[1]}</code>}
                  {!!item.open_annotations && <b>{item.open_annotations} 条未解决</b>}
                  {item.author && <span className="truncate">{item.author}</span>}
                  {deleted_at ? (
                    <span>删除于 {when(deleted_at)}</span>
                  ) : (
                    item.created_at && <time dateTime={item.created_at}>{when(item.created_at)}</time>
                  )}
                  {size && <span>{item.bytes === undefined ? '团队保存' : bytes(item.bytes)}</span>}
                </span>
                {(item.message || server) && <span className="message truncate">{item.message || server}</span>}
              </>
            )
            return (
              <li key={id} style={{ '--i': Math.min(i, 10) } as CSSProperties}>
                {selection ? (
                  <label className="pick-item">
                    <input
                      type="checkbox"
                      aria-label={`选择 ${title}`}
                      disabled={!controls}
                      checked={selection.has(id)}
                      onChange={(e) => choose(id, (e.nativeEvent as MouseEvent).shiftKey)}
                    />
                    <span className="recent-item">{summary}</span>
                  </label>
                ) : (
                  <>
                    {trash ? (
                      <div className="recent-item">{summary}</div>
                    ) : (
                      <a className="recent-item" href={server ? item.url : urlFor(item.name)}>
                        {summary}
                      </a>
                    )}
                    {data?.manage && !trash && (
                      <Tool
                        label={`${pinned ? '取消置顶' : '置顶'} ${title}`}
                        aria-pressed={pinned}
                        disabled={pinning.isPending}
                        onClick={() => pinning.mutate(item)}
                      >
                        <Pin />
                      </Tool>
                    )}
                    {controls && (
                      <Tool
                        label={`${trash ? '恢复' : '删除'} ${title}`}
                        hint={trash ? '恢复' : shared ? '删除共享作品，团队成员将无法访问' : '移入回收站'}
                        disabled={action.isPending}
                        onClick={() => action.mutate([id])}
                      >
                        {trash ? <RotateCcw /> : <Trash2 />}
                      </Tool>
                    )}
                  </>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {data?.more && (
        <Button className="text-action more-items" onClick={() => expand(true)}>
          查看全部交付 <ChevronDown />
        </Button>
      )}
      {data && !items.length && (
        <p className="deliveries empty">
          {query.trim() ? (
            '没有找到相关作品'
          ) : trash ? (
            '回收站为空'
          ) : (
            <>
              还没有交付。让 Agent 执行 <code>artiflux deliver ~/.artiflux/work/作品名</code>
              ，第一版就会出现在这里。
            </>
          )}
        </p>
      )}
    </main>
  )
}
