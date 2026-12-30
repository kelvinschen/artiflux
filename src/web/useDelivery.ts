import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { errorMessage, latest, queries, revision, urlFor } from './client.ts'
import { notify } from './ui/index.tsx'

const params = new URLSearchParams(location.search)
const [, route, artifact, version] = location.pathname.split('/')
export const id = artifact
export const draft = route === 'preview'
const target = draft ? `draft-${id}` : version ? `${id}@${version}` : id
const base = !draft && params.get('base')

/** The delivery the address names, and the one it is compared with. Follows news from the agent. */
export function useDelivery() {
  const current = useQuery(revision(target))
  const head = useQuery({ ...latest(id), enabled: !draft })
  const comparison = useQuery(revision(base ? `${id}@${base}` : '', true))
  const view = current.data,
    original = comparison.data
  useEffect(() => {
    if (
      head.data?.commit &&
      view &&
      head.dataUpdatedAt > current.dataUpdatedAt &&
      (head.data.commit !== view.versions.at(-1)?.commit || head.data.feedback !== view.feedback)
    )
      void queries.invalidateQueries({ queryKey: ['review'] })
  }, [head.dataUpdatedAt, current.dataUpdatedAt])
  useEffect(() => {
    if (!view) return
    if (!draft && !version)
      location.replace(urlFor(view.ref, params.get('file') ?? undefined, params.get('comment') ?? undefined))
    document.title = `${view.name} · Artiflux`
  }, [view])
  useEffect(() => {
    if (current.isRefetchError) notify(errorMessage(current.error))
  }, [current.isRefetchError, current.error])
  return {
    // An address without a version is about to be replaced.
    view: (base && !original) || (!draft && !version) ? undefined : view,
    original,
    error: current.error ?? comparison.error,
  }
}

/** A version together with what was said about it. */
export type Delivery = NonNullable<ReturnType<typeof useDelivery>['view']>
