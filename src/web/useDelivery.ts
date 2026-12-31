import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { errorMessage, latest, queries, revision } from './client.ts'
import { notify } from './ui/index.tsx'

const params = new URLSearchParams(location.search)
const [, route, artifact, part] = location.pathname.split('/')
export const id = artifact
export const draft = route === 'preview'
const base = !draft ? (params.get('base') ?? undefined) : undefined
const compare = base && params.get('compare')
const target = draft ? `draft:${id}` : compare ? `${id}/v${compare}` : part ? `${id}/${part}` : id

/** Resolve a name or note once. Keep the reviewer on that version while the head advances. */
export function useDelivery() {
  const [ref, setRef] = useState(target)
  const current = useQuery(revision(ref, false, base))
  const head = useQuery({ ...latest(id), enabled: !draft })
  const comparison = useQuery(revision(base ? `${id}/v${base}` : '', true))
  const view = current.data,
    original = comparison.data
  const moved = head.data && 'moved' in head.data ? head.data.moved : undefined
  useEffect(() => {
    if (
      head.data &&
      'commit' in head.data &&
      view &&
      head.dataUpdatedAt > current.dataUpdatedAt &&
      (head.data.commit !== view.versions.at(-1)?.commit || head.data.feedback !== view.feedback)
    )
      void queries.invalidateQueries({ queryKey: ['review'] })
  }, [head.dataUpdatedAt, current.dataUpdatedAt])
  useEffect(() => {
    if (!view) return
    if (!draft && view.ref !== ref) {
      queries.setQueryData(revision(view.ref, false, base).queryKey, view)
      setRef(view.ref)
      const path = part ? `${view.ref.split('/')[0]}/${part}` : view.ref
      history.replaceState(null, '', `/a/${path}${location.search}${location.hash}`)
    }
    document.title = `${view.name} · Artiflux`
  }, [view])
  useEffect(() => {
    if (current.isRefetchError && !moved) notify(errorMessage(current.error))
  }, [current.isRefetchError, current.error])
  return { view: base && !original ? undefined : view, original, moved, error: current.error ?? comparison.error }
}

export type Delivery = NonNullable<ReturnType<typeof useDelivery>['view']>
