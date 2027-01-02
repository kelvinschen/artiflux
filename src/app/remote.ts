import { existsSync, mkdtempDisposableSync, openAsBlob } from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'
import { type ClientResponse, DetailedError, hc, parseResponse } from 'hono/client'
import {
  type AnnotationInput,
  type FileEntry,
  type Identity,
  type ImportInput,
  Problem,
  protocol,
  requireValue,
  type Version,
} from '../core/model.ts'
import type { Api } from '../server/api.ts'
import type { RemoteApi } from '../server/remote.ts'
import { History } from '../storage/git.ts'

export async function answer<T extends object>(url: string, request: Promise<T>): Promise<T> {
  try {
    const found = await request
    if (found && typeof found === 'object') return found
    throw new Problem('UNREACHABLE', `${url} did not return Artiflux data.`)
  } catch (error) {
    if (error instanceof Problem) throw error
    const problem = error instanceof DetailedError && error.detail?.data?.error
    if (problem?.code === 'UNAUTHORIZED')
      throw new Problem(problem.code, `Run artiflux login ${url} to sign in again.`)
    if (problem?.code) throw new Problem(problem.code, problem.message)
    const { message, cause } = error as Error & { cause?: Error }
    throw new Problem('UNREACHABLE', `${url} did not answer as an Artiflux server: ${cause?.message ?? message}`)
  }
}

export class Remote {
  readonly url: string
  private readonly headers: Record<string, string>
  private readonly api
  private readonly sync

  constructor(url: string, token: string, label: string) {
    this.url = url
    this.headers = {
      Authorization: `Bearer ${token}`,
      'X-Artiflux-Author': encodeURIComponent(label),
      'X-Artiflux-Protocol': String(protocol),
    }
    const options = { fetch: this.request }
    this.api = hc<Api>(`${url}/api`, options)
    this.sync = hc<RemoteApi>(`${url}/remote`, options)
  }

  private request = async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    for (const [key, value] of Object.entries(this.headers)) headers.set(key, value)
    const response = await fetch(input, { ...init, headers, redirect: 'error' })
    const version = response.headers.get('X-Artiflux-Protocol')
    if (
      (version || (response.ok && response.headers.get('Content-Type')?.includes('application/json'))) &&
      Number(version) !== protocol
    )
      throw new Problem('PROTOCOL', `Upgrade the ${Number(version) > protocol ? 'CLI' : `server at ${this.url}`}.`)
    return response
  }

  me = () => answer(this.url, parseResponse(this.api.me.$get()))
  find = (ref: string, signal?: AbortSignal) =>
    answer(this.url, parseResponse(this.sync.find.$get({ query: { ref } }, { init: { signal } })))
  revision = (ref: string) => answer(this.url, parseResponse(this.sync.revision.$get({ query: { ref } })))
  diff = (from: string, to: string) =>
    answer(this.url, parseResponse(this.sync.diff.$get({ query: { from, to } })))
  inputs = (ref: string, after?: number, signal?: AbortSignal) =>
    answer(
      this.url,
      parseResponse(this.sync.watch.$get({ query: { ref, after: after?.toString() } }, { init: { signal } })),
    )
  feedback = (ref: string, target?: string) =>
    answer(this.url, parseResponse(this.api.feedback.$get({ query: { ref, target } })))
  annotate = (json: AnnotationInput) => answer(this.url, parseResponse(this.api.annotations.$post({ json })))
  check = (id: string, name: string) =>
    answer(this.url, parseResponse(this.sync.share.$get({ query: { id, name } })))
  import = (json: ImportInput) => answer(this.url, parseResponse(this.sync.import.$post({ json })))
  finish = (id: string, last_note: number) =>
    answer(this.url, parseResponse(this.sync.finish.$post({ json: { id, last_note } })))
  trash = (id: string, restore: boolean) =>
    answer(this.url, parseResponse(this.api.trash.$post({ json: { id, restore } })))

  private async transfer(path: string, init?: RequestInit & { duplex?: 'half' }) {
    const response = await answer(this.url, this.request(this.url + path, init))
    if (!response.ok) await answer(this.url, parseResponse(response as ClientResponse<object, 200, 'json'>))
    return response
  }

  async screenshot(id: string, note: string, signal?: AbortSignal) {
    return new Uint8Array(await (await this.transfer(`/api/screenshots/${id}/${note}`, { signal })).arrayBuffer())
  }

  async snapshot(home: string, id: string, { version, commit }: Version) {
    requireValue(/^[0-9a-f]{40}$/.test(commit), 'INVALID_COMMIT', 'Invalid snapshot address.')
    const path = join(home, 'cache', 'snapshots', commit)
    if (existsSync(path)) return path
    const response = await this.transfer(`/remote/snapshot/${id}/${version}`)
    const tree = response.headers.get('X-Artiflux-Tree')
    requireValue(tree && /^[0-9a-f]{40}$/.test(tree), 'INVALID_PACK', 'Missing snapshot tree.')
    using tmp = mkdtempDisposableSync(join(home, 'download-'))
    const snapshot = new History(tmp.path)
    await snapshot.unpack(Readable.fromWeb(response.body as ReadableStream))
    snapshot.check(tree)
    return snapshot.materialize(tree, path)
  }

  async push({ id, name, title }: Identity, head: string, pack: Readable) {
    const query = new URLSearchParams({ id, name, head })
    if (title) query.set('title', title)
    const response = await this.transfer(`/remote/pack?${query}`, {
      method: 'POST',
      body: Readable.toWeb(pack) as globalThis.ReadableStream,
      duplex: 'half',
    })
    return (await response.json()) as { name: string; ready: boolean }
  }

  async deliver(
    dir: string,
    current: FileEntry[],
    manifest: { id: string; base: string; files: FileEntry[]; message?: string },
  ) {
    const body = new FormData()
    body.set('manifest', JSON.stringify(manifest))
    const known = new Set(current.map((f) => f.oid))
    for (const { path, oid } of manifest.files) {
      if (known.has(oid)) continue
      body.set(oid, await openAsBlob(join(dir, path)))
      known.add(oid)
    }
    const response = await this.transfer('/remote/deliver', { method: 'POST', body })
    return (await response.json()) as { version: number; commit: string; message: string; created: boolean }
  }
}
