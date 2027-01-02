import {
  focusManager,
  MutationCache,
  notifyManager,
  QueryCache,
  QueryClient,
  queryOptions,
} from '@tanstack/react-query'
import { DetailedError, hc, type InferRequestType, type InferResponseType, parseResponse } from 'hono/client'
import type { Revision } from '../core/model.ts'
import { link, parseRef } from '../core/refs.ts'
import type { Api } from '../server/api.ts'
import type { DeviceApi } from '../server/device.ts'

const options = { headers: { 'X-Artiflux': 'review' } }
const api = hc<Api>('/api', options)
const devices = hc<DeviceApi>('/', options)

// Lock a form in the same task as its submission. The default timer leaves room for a second Enter.
notifyManager.setScheduler(queueMicrotask)

function checkSession(error: Error) {
  if (signedOut(error) && queries.getQueryState(identity.queryKey)?.status === 'success')
    void queries.invalidateQueries({ queryKey: identity.queryKey })
}

// This server can be reached even while the OS reports that the internet is offline.
export const queries = new QueryClient({
  queryCache: new QueryCache({ onError: checkSession }),
  mutationCache: new MutationCache({ onError: checkSession }),
  defaultOptions: {
    queries: { networkMode: 'always', retry: false },
    mutations: { networkMode: 'always', retry: false },
  },
})

// A CLI review can arrive while a terminal is focused and the browser stays visible.
focusManager.setEventListener((refresh) => {
  const onFocus = () => refresh()
  window.addEventListener('focus', onFocus)
  document.addEventListener('visibilitychange', onFocus)
  return () => {
    window.removeEventListener('focus', onFocus)
    document.removeEventListener('visibilitychange', onFocus)
  }
})

export function errorMessage(error: Error) {
  return error instanceof DetailedError ? (error.detail?.data?.error?.message ?? error.message) : error.message
}

/** Who signs what is written here. Fails with 401 when a shared server does not know this browser. */
export const identity = queryOptions({
  queryKey: ['me'],
  queryFn: ({ signal }) => parseResponse(api.me.$get({}, { init: { signal } })),
  staleTime: Infinity,
})
export const connect = (code: string, approve: boolean) =>
  parseResponse(devices.api.connect.$post({ json: { code, approve } }))
export const signIn = (token: string) => parseResponse(api.login.$post({ json: { token } }))
export const signOut = () => parseResponse(api.logout.$post())
export const signedOut = (error: Error | null) => error instanceof DetailedError && error.statusCode === 401

type ListQuery = InferRequestType<typeof api.list.$get>['query']
export function recent(query: ListQuery) {
  return queryOptions({
    queryKey: ['recent', query],
    queryFn: ({ signal }) => parseResponse(api.list.$get({ query }, { init: { signal } })),
  })
}
export const pin = (id: string, pinned: boolean) => parseResponse(api.pin.$post({ json: { id, pinned } }))
export const trash = (id: string, restore: boolean) => parseResponse(api.trash.$post({ json: { id, restore } }))
export const missing = (error: Error | null) => error instanceof DetailedError && error.statusCode === 404

export function historyFor(ref: string) {
  return queryOptions({
    queryKey: ['history', ref],
    queryFn: ({ signal }) => parseResponse(api.history.$get({ query: { ref } }, { init: { signal } })),
  })
}
export function latest(ref: string) {
  return queryOptions({
    queryKey: ['head', ref],
    queryFn: ({ signal }) => parseResponse(api.head.$get({ query: { ref } }, { init: { signal } })),
    refetchInterval: 5000,
  })
}
// A pinned version and discussion scope belong only to the current visit, including seeded deliveries.
queries.setQueryDefaults(['review', 'revision'], { gcTime: 0 })

export function revision(ref: string) {
  const draft = ref.startsWith('draft:')
  return queryOptions({
    queryKey: [draft ? 'draft' : 'review', 'revision', ref],
    refetchOnMount: draft,
    queryFn: ({ signal, client, queryKey }) => {
      const previous = client.getQueryData<{ feedback?: number; scope?: string }>(queryKey)
      const query = {
        ref,
        after: previous?.feedback?.toString(),
        // An incoming delivery shouldn't narrow a window already following the whole Artifact.
        scope: previous?.scope === ref.split('/')[0] ? ('all' as const) : undefined,
      }
      return parseResponse(api.revision.$get({ query }, { init: { signal } }))
    },
    refetchInterval: draft ? 1400 : false,
    enabled: Boolean(ref),
  })
}

export function annotations(ref: string, target?: string) {
  return queryOptions({
    queryKey: ['review', 'notes', ref, target],
    queryFn: async ({ signal }) =>
      (await parseResponse(api.feedback.$get({ query: { ref, target } }, { init: { signal } }))).annotations,
    enabled: Boolean(ref),
  })
}

export type ResolvedNote = InferResponseType<typeof api.resolved.$get>[number]

export function resolved(ref: string, target?: string) {
  const query = { ref, target }
  return queryOptions({
    queryKey: ['review', 'resolved', query],
    queryFn: ({ signal }) => parseResponse(api.resolved.$get({ query }, { init: { signal } })),
  })
}

type NoteInput = InferRequestType<typeof api.annotations.$post>['json']
type ResultInput = InferRequestType<typeof api.results.$post>['json']

export const writeBatch = (json: InferRequestType<typeof api.complete.$post>['json']) =>
  parseResponse(api.complete.$post({ json }))
export const writeAnnotation = (json: NoteInput) => parseResponse(api.annotations.$post({ json }))
export const share = (json: InferRequestType<typeof api.share.$post>['json']) =>
  parseResponse(api.share.$post({ json }))
export const changeNote = (json: InferRequestType<typeof api.change.$post>['json']) =>
  parseResponse(api.change.$post({ json }))

export const rawUrl = (view: Revision, file: string) => `${contentUrl(view, file)}?raw`
export function original(view: Revision, file: string, oid: string) {
  const { ref } = view
  return queryOptions({
    queryKey: ref.startsWith('draft:') ? ['original', ref, file, oid] : ['original', oid],
    staleTime: Infinity,
    queryFn: async ({ signal }) => {
      const response = await fetch(rawUrl(view, file), { signal })
      if (!response.ok) throw Error((await response.json()).error.message)
      return response.text()
    },
  })
}
export const readResult = async (id: string, key: string) =>
  (await parseResponse(api.results.$get({ query: { id, key } }))).payload
export const writeResult = (json: ResultInput) => parseResponse(api.results.$post({ json }))

export function urlFor(ref: string) {
  return link(location.origin, parseRef(ref, location.origin))
}

export const contentUrl = ({ content }: Pick<Revision, 'content'>, file: string) =>
  content + file.split('/').map(encodeURIComponent).join('/')

export function localFile(content: string, href: string, base: URL) {
  const url = URL.parse(href, base)
  if (url?.origin !== base.origin || !url.pathname.startsWith(content)) return
  try {
    return {
      url,
      path: decodeURIComponent(url.pathname.slice(content.length)),
      hash: decodeURIComponent(url.hash.slice(1)),
      search: url.search,
    }
  } catch {
    return
  }
}

/** Intranet HTTP pages can lack the async Clipboard API. Keep copying on the click gesture. */
export async function copyText(text: string) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
    const input = document.createElement('textarea')
    input.value = text
    input.style.cssText = 'position:fixed;left:-9999px;top:0'
    document.body.append(input)
    try {
      input.select()
      return document.execCommand('copy')
    } finally {
      input.remove()
    }
  } catch {
    return false
  }
}

export async function copyRef(ref: string, notify: (message: string) => void, label?: string) {
  if (await copyText(ref)) notify(label ?? `已复制 ${ref}`)
  else notify(label ? '复制失败' : ref)
}
