import { setTimeout } from 'node:timers/promises'
import { importInput } from '../core/inputs.ts'
import { type AnnotationInput, type Feedback, Problem, requireValue, signed } from '../core/model.ts'
import { link, parseRef, type Ref, shortRef } from '../core/refs.ts'
import { annotate, exported, feedback } from './annotations.ts'
import { type Library, receipt, serverUrl } from './library.ts'
import { Remote } from './remote.ts'

/**
 * The view of one CLI user. Every Artifact has a single home: this store, or the server it was published to.
 * Deliveries and feedback go to that home. This store only keeps a copy of a published history.
 */
export class Desk {
  private readonly lib: Library
  private readonly author: string

  constructor(lib: Library, author: string) {
    this.lib = lib
    this.author = author
  }

  private connect(url: string) {
    const known = this.lib.catalog.remotes().find((r) => r.url === url)
    requireValue(known, 'UNKNOWN_SERVER', `Run artiflux remote add NAME ${url} first.`)
    return new Remote(url, known.token, this.author)
  }

  /** How a server signs what this user writes there. */
  private signature(url: string) {
    return signed(this.lib.catalog.remotes().find((r) => r.url === url)!.author, this.author)
  }

  /** The server of a published Artifact, once all of its feedback has arrived there. */
  private settled(id: string, url: string) {
    requireValue(
      !this.lib.catalog.discussed(id).length,
      'UNFINISHED',
      `Some feedback has not reached ${url} yet. Run artiflux publish ${id} --yes again.`,
    )
    return this.connect(url)
  }

  /** The server a reference lives on. A link names it. An ID has to be known here. */
  private home(ref: Ref & { origin?: string }) {
    return ref.origin && ref.origin !== this.lib.origin ? ref.origin : this.lib.catalog.find(ref.id).remote
  }

  private locate(input: string) {
    const ref = parseRef(input)
    const url = this.home(ref)
    return { ref, remote: url ? this.settled(ref.id, url) : undefined }
  }

  /** Bring the copy of a published history up to date. Returns the head this store knew before. */
  private async pull(remote: Remote, id: string) {
    const { history, catalog } = this.lib
    const { commit, name } = await remote.head(id)
    requireValue(commit, 'NOT_FOUND', `Nothing was delivered to ${id}.`)
    catalog.follow(id, name, remote.url)
    const known = history.head(id)
    if (known !== commit) {
      await history.unpack(await remote.pull(id, known))
      // The server decides. After it was restored from a backup, its history may have to replace this copy.
      history.check(commit, known && history.contains(commit, known) ? known : '')
      history.advance(id, commit)
    }
    return known
  }

  async list(query?: string) {
    const { artifacts } = this.lib.list(query)
    const unreachable: { server: string; reason: string }[] = []
    const published = await Promise.all(
      this.lib.catalog.remotes().map(async ({ name, url }) => {
        try {
          const remote = this.connect(url)
          const queries = [query, ...(query ? this.lib.catalog.copies(url, query) : [])]
          const found = (await Promise.all(queries.map((q) => remote.list(q)))).flatMap((r) => r.artifacts)
          return [...new Map(found.map((item) => [item.id, item])).values()].map((item) => {
            const copy = this.lib.catalog.known(item.id)
            return { ...item, server: name, working_directory: copy ? this.lib.directory(copy) : null }
          })
        } catch (error) {
          unreachable.push({ server: name, reason: (error as Error).message })
          return []
        }
      }),
    )
    return { artifacts: [...artifacts, ...published.flat()], ...(unreachable.length ? { unreachable } : {}) }
  }

  async deliver(path: string, options: { message?: string; file?: string; to?: string }) {
    const { lib, author } = this
    const { history } = lib
    const { message, file } = options
    const to = options.to ? this.locate(options.to) : undefined
    let known = to?.remote && (await this.pull(to.remote, to.ref.id))
    const { artifact, dir } = lib.claim(path, to?.ref.id)
    const { id, name, remote: url } = artifact
    if (!url) return lib.deliver(path, message, file, author)
    const remote = this.settled(id, url)
    known ??= await this.pull(remote, id)
    const next = history.prepare(artifact, dir, this.signature(url), message, file)
    if (next.created) {
      const latest = history.versions(id).at(-1)!
      requireValue(
        !known || known === next.previous,
        'CONFLICT',
        `${latest.author} delivered ${id}@${latest.version} since your last look. Check it, then deliver again.`,
      )
      const change = { name, head: next.commit, base: next.previous }
      await remote.push(id, change, history.pack(next.commit, next.previous))
      history.advance(id, next.commit)
    }
    return receipt(url, id, next, file)
  }

  async show(input: string, paths: string[]) {
    const { ref, remote } = this.locate(input)
    if (!remote) return this.lib.show(input, paths)
    await this.pull(remote, ref.id)
    const note = ref.note ? (await remote.feedback(shortRef(ref))).annotations[0] : undefined
    const screenshot = note?.screenshot && (await remote.screenshot(ref.note!))
    return this.lib.show(link(remote.url, ref), paths, { origin: remote.url, note, screenshot })
  }

  async diff(from: string, to: string) {
    const { ref, remote } = this.locate(from)
    if (!remote) return this.lib.diff(from, to)
    await this.pull(remote, ref.id)
    return this.lib.diff(shortRef(ref), shortRef(parseRef(to)), remote.url)
  }

  async feedback(input: string, target?: string): Promise<Feedback> {
    const { ref, remote } = this.locate(input)
    return remote ? remote.feedback(shortRef(ref), target) : feedback(this.lib, input, target)
  }

  async annotate(input: Omit<AnnotationInput, 'positions' | 'request_id'>) {
    const { ref, remote } = this.locate(input.ref)
    if (!remote) return annotate(this.lib, input, undefined, this.author)
    // A copied link already names the file it shows.
    const target = input.target ?? (ref.note ? undefined : ref.file)
    return remote.annotate({ ...input, ref: shortRef(ref), target })
  }

  /**
   * Wait until something needs this user: an open note where someone else spoke last, or a new page
   * result. A reply takes its note off the list, so no note is lost between calls. A result
   * from before the call does not end the wait, but is part of what it returns.
   */
  async wait(input: string, seconds: number, target?: string) {
    const deadline = Date.now() + seconds * 1000
    const { remote } = this.locate(input)
    const me = remote ? this.signature(remote.url) : this.author
    const unanswered = async () => {
      const current = await this.feedback(input, target)
      const annotations = current.annotations.filter(
        (note) => note.status === 'open' && (note.replies.at(-1) ?? note).author !== me,
      )
      return { ...current, annotations }
    }
    let current = await unanswered()
    const seen = current.results?.at(-1)?.id
    while (!current.annotations.length && current.results?.at(-1)?.id === seen && Date.now() < deadline) {
      await setTimeout(remote ? 3000 : 1000)
      try {
        current = await unanswered()
      } catch (error) {
        // A server that restarts should not end a long wait.
        if (!(error instanceof Problem && error.code === 'UNREACHABLE')) throw error
      }
    }
    return current
  }

  /** Move an Artifact to a server: first its history, then its feedback. Repeating it finishes an interrupted move. */
  async publish(input: string, name: string | undefined, confirmed: boolean) {
    const { catalog, history } = this.lib
    const { id, version, note } = parseRef(input, this.lib.origin)
    requireValue(!version && !note, 'INVALID_REF', 'Publish a whole artifact by its ID.')
    const artifact = catalog.find(id)
    const servers = catalog.remotes()
    const server = name ? servers.find((r) => r.name === name) : servers.length === 1 ? servers[0] : undefined
    requireValue(server, 'UNKNOWN_SERVER', 'Name a server from artiflux remote list, or add one.')
    const { url } = server
    requireValue(
      !artifact.remote || artifact.remote === url,
      'CONFLICT',
      `${id} already lives on ${artifact.remote}.`,
    )
    const versions = history.versions(id)
    requireValue(versions.length, 'NOT_DELIVERED', 'Deliver this directory first.')
    const pieces = [...exported(this.lib, id)]
    const latest = versions.at(-1)!.commit
    // Files that a later version dropped are shared too.
    const files = new Set(Object.values(history.changes(latest)).flatMap((c) => c.map((f) => f.path)))
    const plan = {
      id,
      server: server.name,
      url: `${url}/a/${id}`,
      versions: versions.length,
      annotations: pieces.reduce((sum, piece) => sum + piece.notes.length, 0),
      files: [...files].sort(),
      latest_bytes: history.files(latest).reduce((sum, f) => sum + f.size, 0),
    }
    if (!confirmed) return { ...plan, published: false }
    requireValue(
      pieces.every((piece) => importInput.safeParse(piece).success),
      'NOT_PORTABLE',
      'This store is a server itself. Its feedback is already signed and cannot move to another one.',
    )
    const remote = this.connect(url)
    const base = await remote.head(id).then(
      (found) => found.commit,
      (error) => {
        if (error instanceof Problem && error.code === 'NOT_FOUND') return ''
        throw error
      },
    )
    // A server that lost the Artifact gets it back from this copy.
    if (!artifact.remote || !base) {
      const before = history.head(id)
      const head = history.sign(id, server.author)
      if (base && !history.contains(head, base)) {
        // The receipt of an earlier push may have been lost before someone else delivered.
        await history.unpack(await remote.pull(id, head))
        requireValue(history.contains(base, head), 'CONFLICT', `${url} has a different history for ${id}.`)
      } else if (base !== head)
        await remote.push(id, { name: artifact.name, head, base }, history.pack(head, base))
      catalog.bind(id, url, () => history.advance(id, head, before))
    }
    for (const piece of exported(this.lib, id)) await remote.import(piece)
    catalog.moved(id)
    await this.pull(remote, id)
    return { ...plan, published: true }
  }

  /** Remove an Artifact everywhere. Once its server is forgotten here, only the local copy goes. */
  async remove(input: string) {
    const ref = parseRef(input)
    const { id } = ref
    requireValue(!ref.version && !ref.note, 'INVALID_REF', 'Remove a whole artifact by its ID.')
    const url = this.home(ref)
    const { catalog } = this.lib
    const known = catalog.known(id)
    const copy = known && known.remote === url
    const listed = catalog.remotes().some((r) => r.url === url)
    if (url && (listed || !copy))
      await this.connect(url)
        .remove(id)
        .catch((error) => {
          // Someone else may have removed it already. The local copy still has to go.
          if (!(copy && error instanceof Problem && error.code === 'NOT_FOUND')) throw error
        })
    if (copy) this.lib.remove(id)
    return { id, removed_from: (listed && url) || 'this store' }
  }

  async addServer(name: string, address: string, token: string) {
    const url = serverUrl(address)
    requireValue(/^\S+$/.test(token), 'INVALID_TOKEN', 'Enter the one line that artiflux token add printed.')
    requireValue(url !== this.lib.origin, 'INVALID_URL', 'This is the address of this store itself.')
    const { name: author, shared } = await new Remote(url, token, this.author).me()
    requireValue(shared, 'NOT_SHARED', 'That Artiflux has no login. Start it with ARTIFLUX_URL.')
    // The server answers with the full signature of this CLI.
    this.lib.catalog.addRemote(name, url, token, author.split('/')[0])
    return { name, url, signed_as: author }
  }
}
