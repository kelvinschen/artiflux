import {
  focusManager,
  notifyManager,
  QueryClient,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query'
import { DetailedError, hc, type InferRequestType, parseResponse } from 'hono/client'
import { useState } from 'react'
import type { Revision } from '../core/model.ts'
import { link, parseRef } from '../core/refs.ts'
import type { Api } from '../server/api.ts'

const api = hc<Api>('/api', { headers: { 'X-Artiflux': 'review' } })

// Lock a form in the same task as its submission. The default timer leaves room for a second Enter.
notifyManager.setScheduler(queueMicrotask)

// This server can be reached even while the OS reports that the internet is offline.
export const queries = new QueryClient({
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
export const signIn = (token: string) => parseResponse(api.login.$post({ json: { token } }))
export const signOut = () => parseResponse(api.logout.$post())
export const signedOut = (error: Error | null) => error instanceof DetailedError && error.statusCode === 401

export const recent = queryOptions({
  queryKey: ['recent'],
  queryFn: ({ signal }) => parseResponse(api.list.$get({ query: {} }, { init: { signal } })),
})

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
export function revision(ref: string, base = false) {
  const draft = ref.startsWith('draft-')
  const query = base ? { ref, base: '1' as const } : { ref }
  return queryOptions({
    queryKey: [draft ? 'draft' : 'review', ref, base],
    queryFn: ({ signal }) => parseResponse(api.revision.$get({ query }, { init: { signal } })),
    refetchInterval: draft ? 1400 : false,
    enabled: Boolean(ref),
  })
}

type NoteInput = InferRequestType<typeof api.annotations.$post>['json']
type ResultInput = InferRequestType<typeof api.results.$post>['json']
type ReviewRequest = InferRequestType<typeof api.reviews.$post>['json']

export type ProposedResult = Pick<ResultInput, 'key' | 'payload'>

export const writeAnnotation = (json: NoteInput, png?: string) =>
  png
    ? parseResponse(api.captures.$post({ json: { ...json, png } }))
    : parseResponse(api.annotations.$post({ json }))
export const changeNote = (json: InferRequestType<typeof api.change.$post>['json']) =>
  parseResponse(api.change.$post({ json }))
export const requestId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => n.toString(16).padStart(2, '0')).join('')

export const rawUrl = (view: Revision, file: string) => `${contentUrl(view, file)}?raw`
export function original(view: Revision, file: string, oid: string) {
  const { ref } = view
  return queryOptions({
    queryKey: ref.startsWith('draft-') ? ['original', ref, file, oid] : ['original', oid],
    staleTime: Infinity,
    queryFn: async ({ signal }) => {
      const response = await fetch(rawUrl(view, file), { signal })
      if (!response.ok) throw Error((await response.json()).error.message)
      return response.text()
    },
  })
}
export const writeResult = (json: ResultInput) => parseResponse(api.results.$post({ json }))
export const writeReview = (json: ReviewRequest) => parseResponse(api.reviews.$post({ json }))

export function useReviewWrite<Input, Output>(mutationFn: (input: Input) => Promise<Output>) {
  const client = useQueryClient()
  const refresh = () => client.invalidateQueries({ queryKey: ['review'] })
  const [retry, setRetry] = useState<Input>()
  const write = useMutation({
    mutationFn,
    onSuccess: async () => {
      await refresh()
      setRetry(undefined)
    },
    onError(error, request) {
      const status = error instanceof DetailedError && error.statusCode
      if (status >= 400 && status < 500 && status !== 408) return
      setRetry(request)
    },
  })
  return {
    ...write,
    retry,
    warning:
      write.error instanceof DetailedError ? errorMessage(write.error) : retry && '提交结果未确认，可安全重试',
    locked: write.isPending || !!retry,
    cancel() {
      // A missing receipt doesn't mean the server discarded the write.
      if (retry) {
        setRetry(undefined)
        void refresh()
      }
      write.reset()
    },
  }
}

export function urlFor(ref: string, file?: string, note?: string, base?: number) {
  return link(location.origin, { ...parseRef(ref, location.origin), file, note }, base)
}

/** Read an older note beside the version on screen, so the reviewer can check whether it was handled. */
export function besideUrl(view: string, note: { ref: string; id: string; target?: string }) {
  const older = parseRef(note.ref, location.origin).version!
  const current = parseRef(view, location.origin).version!
  if (older > current) return urlFor(note.ref, note.target, note.id)
  const url = new URL(urlFor(view, note.target, note.id, older))
  url.searchParams.set('side', 'base')
  return url.href
}

export const contentUrl = ({ content }: Pick<Revision, 'content'>, file: string) =>
  content + file.split('/').map(encodeURIComponent).join('/')

/** Intranet HTTP pages can lack the async Clipboard API. Keep copying on the click gesture. */
export async function copyRef(ref: string, notify: (message: string) => void, label?: string) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(ref)
    } else {
      const input = document.createElement('textarea')
      input.value = ref
      input.style.cssText = 'position:fixed;left:-9999px;top:0'
      document.body.append(input)
      try {
        input.select()
        if (!document.execCommand('copy')) return notify(label ? '复制失败' : ref)
      } finally {
        input.remove()
      }
    }
    notify(label ?? `已复制 ${ref}`)
  } catch {
    notify(label ? '复制失败' : ref)
  }
}
