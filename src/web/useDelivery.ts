import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import type { Viewport } from './canvas/geometry.ts'
import { errorMessage, latest, missing, queries, revision } from './client.ts'
import { notify } from './ui/index.tsx'

const [, route, artifact] = location.pathname.split('/')
export const id = artifact
export const draft = route === 'preview'

export interface Visit {
  ref: string
  stable: boolean
  view?: string
  viewTitle?: string
  file?: string
  note?: { id: string; index: number }
  hash?: string
  search?: string
  camera?: Viewport
  board?: string
  scroll?: { top: number; left: number }
  discussion?: number
  source?: string
  back?: string
  side?: boolean
}

export type OpenFile = (file: string, place?: Pick<Visit, 'hash' | 'search'>) => void

function initial(): Visit {
  const part = location.pathname.split('/')[3]
  const note = part?.split('note@')[1]
  const params = new URLSearchParams(location.search)
  let hash = location.hash.slice(1)
  try {
    hash = decodeURIComponent(hash)
  } catch {
    // A literal percent sign is also valid in an anchor.
  }
  return {
    ref: draft ? `draft:${id}` : part ? `${id}/${part}` : id,
    stable: !part,
    view: params.get('view') ?? undefined,
    file: params.get('file') ?? undefined,
    note: note ? { id: note, index: 0 } : undefined,
    hash,
    search: params.get('query') ?? undefined,
  }
}

/** Resolve the address once. Refreshes of this window's feedback always use the pinned ref. */
export function useDelivery() {
  const [visit, setVisit] = useState(initial)
  const current = useQuery(revision(visit.ref))
  const head = useQuery({ ...latest(id), enabled: !draft })
  const view = current.data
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
    if (view.ref !== visit.ref) {
      queries.setQueryData(revision(view.ref).queryKey, view)
      const fixed = { ...visit, ref: view.ref }
      history.replaceState(fixed, '')
      setVisit(fixed)
    }
    document.title = `${view.name} · Artiflux`
  }, [view, visit.ref])
  useEffect(() => {
    if (current.isRefetchError && !moved) notify(errorMessage(current.error))
  }, [current.isRefetchError, current.error])
  const error = missing(head.error) ? head.error : current.error
  return { view: missing(error) ? undefined : view, visit, setVisit, moved, error }
}

export type Delivery = NonNullable<ReturnType<typeof useDelivery>['view']>
