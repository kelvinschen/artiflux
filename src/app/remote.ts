import { Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'
import { type ClientResponse, DetailedError, hc, parseResponse } from 'hono/client'
import { type AnnotationInput, type ImportInput, Problem, type ReviewInput, requireValue } from '../core/model.ts'
import type { Api } from '../server/api.ts'
import type { RemoteApi } from '../server/remote.ts'

/** Turn every way a request can fail into one Problem with a stable code. */
async function answer<T extends object>(url: string, request: Promise<T>): Promise<T> {
  let reason: string
  try {
    const found = await request
    if (typeof found === 'object') return found
    // A portal or a login page of a proxy also answers with success.
    reason = 'it sent a web page'
  } catch (error) {
    const problem = error instanceof DetailedError && error.detail?.data?.error
    if (problem?.code === 'UNAUTHORIZED')
      throw new Problem(
        problem.code,
        `${url} does not accept this token. Run artiflux remote add NAME ${url} with a new one.`,
      )
    if (problem?.code === 'NOT_FOUND')
      throw new Problem(
        problem.code,
        `${url} does not have this artifact. If it was removed there, publish ID --yes restores it from this machine and remove ID forgets it.`,
      )
    if (problem?.code) throw new Problem(problem.code, problem.message)
    const { message, cause } = error as Error & { cause?: NodeJS.ErrnoException }
    if (!(error instanceof DetailedError)) reason = cause?.message || cause?.code || message
    else if (error.statusCode === 413) reason = 'status 413, so raise the body limit of its proxy'
    else reason = `status ${error.statusCode}`
  }
  throw new Problem('UNREACHABLE', `${url} did not answer as an Artiflux server: ${reason}`)
}

/** Another Artiflux, reached over HTTP. */
export class Remote {
  readonly url: string
  private readonly headers: Record<string, string>
  private readonly api
  private readonly sync

  constructor(url: string, token: string, label: string) {
    this.url = url
    this.headers = { Authorization: `Bearer ${token}`, 'X-Artiflux-Author': encodeURIComponent(label) }
    const options = (limit?: number) => ({
      headers: this.headers,
      fetch: (input: RequestInfo | URL, init?: RequestInit) =>
        // A redirect would hand the token to an address nobody chose.
        fetch(input, { ...init, redirect: 'error', signal: limit ? AbortSignal.timeout(limit) : undefined }),
    })
    this.api = hc<Api>(`${url}/api`, options(60_000))
    // Histories and screenshots can take minutes, so only silence ends these.
    this.sync = hc<RemoteApi>(`${url}/remote`, options())
  }

  me = () => answer(this.url, parseResponse(this.api.me.$get()))
  list = (q = '') => answer(this.url, parseResponse(this.api.list.$get({ query: { q } })))
  async head(id: string) {
    const found = await answer(this.url, parseResponse(this.api.head.$get({ query: { ref: id } })))
    // It becomes a Git argument here.
    requireValue(/^([0-9a-f]{40})?$/.test(found.commit), 'INVALID_COMMIT', `${this.url} sent an unusable answer.`)
    return found
  }
  feedback = (ref: string, target?: string) =>
    answer(this.url, parseResponse(this.api.feedback.$get({ query: { ref, target } })))
  annotate = (json: AnnotationInput) => answer(this.url, parseResponse(this.api.annotations.$post({ json })))
  review = (json: ReviewInput) => answer(this.url, parseResponse(this.api.reviews.$post({ json })))
  import = (json: ImportInput) => answer(this.url, parseResponse(this.sync.import.$post({ json })))
  remove = (id: string) => answer(this.url, parseResponse(this.sync.remove.$post({ json: { id } })))

  /** Bodies that are not JSON. */
  private async transfer(path: string, init?: RequestInit & { duplex: 'half' }) {
    const request = fetch(`${this.url}${path}`, { ...init, headers: this.headers, redirect: 'error' })
    const response = await answer(this.url, request)
    // parseResponse reads the error body of a failed response, and throws.
    if (!response.ok) await answer(this.url, parseResponse(response as ClientResponse<object, 200, 'json'>))
    return response
  }

  async screenshot(note: string) {
    return new Uint8Array(await (await this.transfer(`/api/screenshots/${note}`)).arrayBuffer())
  }

  async pull(id: string, have: string) {
    const { body } = await this.transfer(`/remote/pack/${id}?have=${have}`)
    return Readable.fromWeb(body as ReadableStream)
  }

  async push(id: string, query: { name: string; head: string; base: string }, pack: Readable) {
    const response = await this.transfer(`/remote/pack/${id}?${new URLSearchParams(query)}`, {
      method: 'POST',
      body: Readable.toWeb(pack) as globalThis.ReadableStream,
      duplex: 'half',
    })
    await answer(this.url, parseResponse(response as ClientResponse<object, 200, 'json'>))
  }
}
