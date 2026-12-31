import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { sep } from 'node:path'
import { type AnnotationInput, type Feedback, Problem, requireValue } from '../core/model.ts'
import { link, parseRef, type Ref, shortRef } from '../core/refs.ts'
import { checkDirectory } from '../storage/catalog.ts'
import { directory } from '../storage/files.ts'
import { annotate, feedback } from './annotations.ts'
import { changes, type DeliveryOptions, type Library, receipt, select, serverUrl } from './library.ts'
import { Remote } from './remote.ts'
import { share } from './share.ts'

function summary(changes: Record<string, string>) {
  return Object.entries(changes)
    .map(([path, status]) => `${status}  ${path}`)
    .join('\n')
}

/** Resolve each reference independently. The login list never selects a default delivery site. */
export class Desk {
  private readonly lib: Library
  private readonly author: string

  constructor(lib: Library, author: string) {
    this.lib = lib
    this.author = author
  }

  private connect(url: string) {
    const known = this.lib.catalog.remotes().find((r) => r.url === url)
    requireValue(known, 'UNKNOWN_SERVER', `Run artiflux login ${url} first.`)
    return new Remote(url, known.token, this.author)
  }

  private async resolve(ref: Ref) {
    const { catalog, origin } = this.lib
    if (!ref.origin) return catalog.resolve(ref.id)
    if (ref.origin === origin) return catalog.find(ref.id)
    const remote = this.connect(ref.origin)
    const item = await remote.find(ref.id)
    catalog.remember(item, remote.url)
    return catalog.find(item.id)
  }

  private async locate(input: string) {
    const ref = parseRef(input)
    const artifact = await this.resolve(ref)
    return {
      ref: { ...ref, id: artifact.id },
      artifact,
      remote: artifact.remote ? this.connect(artifact.remote) : undefined,
    }
  }

  async deliver(path: string, options: DeliveryOptions) {
    const { lib, author } = this
    const dir = directory(path, lib.home)
    const linked = options.to ? undefined : lib.catalog.byDirectory(dir)
    if (options.name || options.title) checkDirectory(linked)
    if (!options.to && !linked?.remote) return lib.deliver(dir, options, author)
    const { ref, artifact, remote } = await this.locate(options.to ?? linked!.id)
    requireValue(
      !ref.note && !options.name && !options.title,
      'INVALID_REF',
      'Continue an Artifact by name, ID or version.',
    )
    const bound = linked ?? lib.catalog.byDirectory(dir)
    checkDirectory(bound, artifact.id)
    if (!remote) return lib.deliver(dir, { ...options, to: shortRef(ref) }, author)
    const { name, id } = artifact
    requireValue(
      options.to || !dir.startsWith(realpathSync(tmpdir()) + sep),
      'TARGET_REQUIRED',
      `This temporary directory was shared. To continue, use --to ${name}.`,
    )
    const latest = await remote.revision(id)
    const { current, versions } = latest
    const base = ref.version ? select(versions, ref.version) : versions.find((v) => v.commit === bound?.base)
    const { files, skipped } = lib.history.manifest(dir, options.file)
    const delta = changes(latest.files, files)
    const same = Object.keys(delta).length === 0
    const latestRef = `${name}/v${current.version}`
    if (!same && base?.commit !== current.commit) {
      const prior = base && `${name}/v${base.version}`
      const info = prior
        ? `Team changes since ${prior}:\n${summary((await remote.diff(prior, latestRef)).changes)}\nRun artiflux diff ${prior} ${latestRef}.`
        : `Proposed changes to ${latestRef}:\n${summary(delta)}`
      throw new Problem(
        'CONFLICT',
        `${info}\nReview and integrate the latest delivery before using --to ${latestRef}.`,
      )
    }
    const next = await remote.deliver(dir, latest.files, {
      id,
      base: current.commit,
      files,
      message: options.message,
    })
    lib.catalog.remember(artifact, remote.url, dir, next.commit)
    return receipt(remote.url, artifact, next, skipped, options.file)
  }

  async show(input: string, paths: string[]) {
    const { ref, remote } = await this.locate(input)
    return this.lib.show(ref, paths, remote)
  }

  async diff(from: string, to: string) {
    const a = await this.locate(from)
    const b = await this.locate(to)
    requireValue(
      a.ref.id === b.ref.id && a.remote?.url === b.remote?.url,
      'INVALID_DIFF',
      'Compare two versions of the same Artifact.',
    )
    return (a.remote ?? this.lib).diff(shortRef(a.ref), shortRef(b.ref))
  }

  async feedback(input: string, target?: string): Promise<Feedback> {
    const { ref, remote } = await this.locate(input)
    return remote ? remote.feedback(shortRef(ref), target) : feedback(this.lib, shortRef(ref), target)
  }

  async annotate(input: Omit<AnnotationInput, 'request_id'>) {
    const { ref, remote } = await this.locate(input.ref)
    const target = input.target ?? (ref.note ? undefined : ref.file)
    const command = { ...input, ref: shortRef(ref), target }
    return remote ? remote.annotate(command) : annotate(this.lib, command, this.author)
  }

  async share(input: string, address?: string, options: { yes?: boolean; as?: string } = {}) {
    requireValue(!this.lib.shared, 'NOT_PORTABLE', 'Only a local Artifact can be shared.')
    const ref = parseRef(input)
    requireValue(!ref.version && !ref.note, 'INVALID_REF', 'Share a whole Artifact.')
    const artifact = await this.resolve(ref)
    if (artifact.remote) {
      requireValue(!options.as, 'ALREADY_SHARED', 'Choose --as only on the first share.')
      return {
        shared: true as const,
        id: artifact.id,
        name: artifact.name,
        url: link(artifact.remote, { id: artifact.name }),
      }
    }
    const server = this.server(address)
    return share(this.lib, artifact, this.connect(server.url), server.author, options)
  }

  async remove(input: string) {
    const { ref, remote } = await this.locate(input)
    requireValue(!ref.version && !ref.note, 'INVALID_REF', 'Remove a whole Artifact.')
    const { id } = ref
    if (remote) {
      await remote.remove(id)
      this.lib.catalog.forget(id)
    } else this.lib.remove(id)
    return { id, removed_from: remote?.url ?? 'this store' }
  }

  server(address?: string) {
    const servers = this.lib.catalog.remotes()
    const server = address
      ? servers.find((r) => r.url === address.replace(/\/$/, '') || new URL(r.url).host === address)
      : servers.length === 1
        ? servers[0]
        : undefined
    requireValue(server, 'UNKNOWN_SERVER', 'Choose a server from artiflux login.')
    return server
  }

  async login(address: string, token: string) {
    const url = serverUrl(address)
    requireValue(/^\S+$/.test(token), 'INVALID_TOKEN', 'Enter the one line that artiflux token add printed.')
    requireValue(url !== this.lib.origin, 'INVALID_URL', 'This is the address of this store itself.')
    const { name: author, shared } = await new Remote(url, token, this.author).me()
    requireValue(shared, 'NOT_SHARED', 'That Artiflux has no login. Start it with ARTIFLUX_URL.')
    this.lib.catalog.login(url, token, author.split('/')[0])
    return { url, signed_as: author }
  }
}
