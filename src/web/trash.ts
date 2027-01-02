import { errorMessage, queries, trash } from './client.ts'
import { notify } from './ui/index.tsx'

export async function move(ids: string[], restore: boolean) {
  const results = await Promise.allSettled(ids.map((id) => trash(id, restore)))
  const done = ids.filter((_, i) => results[i].status === 'fulfilled')
  const failure = results.find((r) => r.status === 'rejected')
  const message = restore ? `已恢复 ${done.length} 份作品` : `已将 ${done.length} 份作品移入回收站，30 天内可恢复`
  const problem = failure && `${ids.length - done.length} 份操作失败，${errorMessage(failure.reason)}`
  notify(
    [done.length && message, problem].filter(Boolean).join('。'),
    !restore && done.length ? () => void move(done, true) : undefined,
  )
  if (done.length) void queries.invalidateQueries({ queryKey: ['recent'] })
  return done
}
