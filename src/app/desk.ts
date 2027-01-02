import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { sep } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import {
  type Annotation,
  type AnnotationInput,
  type Feedback,
  Problem,
  requireValue,
  type WatchInput,
} from '../core/model.ts'
import { link, parseRef, type Ref, shortRef } from '../core/refs.ts'
import { checkDirectory } from '../storage/catalog.ts'
import { directory, workName } from '../storage/files.ts'
import { annotate, feedback } from './annotations.ts'
import { changes, type DeliveryOptions, type Library, receipt, select, serverUrl } from './library.ts'
import { Remote } from './remote.ts'
import { share } from './share.ts'

export interface WatchOptions {
  only?: WatchInput['type']
  once?: boolean
  timeout?: number
}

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

  private localEntry(ref: Ref) {
    const { catalog, origin } = this.lib
    if (!ref.origin) return catalog.resolve(ref.id)
    return ref.origin === origin ? catalog.onSite(ref.id) : undefined
  }

  private async resolve(ref: Ref, signal?: AbortSignal) {
    const { catalog } = this.lib
    const known = this.localEntry(ref)
    if (known && known.deleted === null) return known
    // Another machine may have restored an Artifact since we last saw it.
    if (known && !known.remote) return catalog.find(known.id)
    const remote = this.connect(known?.remote ?? ref.origin!)
    const item = await remote.find(known?.id ?? ref.id, signal)
    catalog.remember(item, remote.url)
    return catalog.find(item.id)
  }

  private async locate(input: string, signal?: AbortSignal) {
    const ref = parseRef(input)
    const artifact = await this.resolve(ref, signal)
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
    const bound = lib.catalog.byDirectory(dir)
    checkDirectory(bound, artifact.id)
    if (!remote) return lib.deliver(dir, { ...options, to: shortRef(ref) }, author)
    const { name, id } = artifact
    requireValue(
      options.to || workName(dir, lib.home) || !dir.startsWith(realpathSync(tmpdir()) + sep),
      'TARGET_REQUIRED',
      `This temporary directory was shared. To continue, use --to ${name}.`,
    )
    const latest = await remote.revision(id)
    const { current, versions } = latest
    const base = ref.version ? select(versions, ref.version) : versions.find((v) => v.commit === bound?.base)
    const { files, skipped } = lib.history.manifest(dir)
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
    lib.catalog.remember(latest.artifact, remote.url, dir, next.commit)
    return receipt(remote.url, artifact, next, skipped)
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

  private async screenshots(
    id: string,
    notes: Pick<Annotation, 'note_ref' | 'screenshot' | 'screenshot_file'>[],
    remote?: Remote,
    signal?: AbortSignal,
  ) {
    for (const note of notes) {
      if (!note.screenshot) continue
      // A withdrawn or unavailable image must not hide the rest of the feedback.
      note.screenshot_file = await this.lib
        .screenshotFile(id, parseRef(note.note_ref).note!, remote, signal)
        .catch(() => undefined)
    }
  }

  async feedback(input: string, target?: string): Promise<Feedback> {
    const { ref, remote } = await this.locate(input)
    const result = remote
      ? await remote.feedback(shortRef(ref), target)
      : feedback(this.lib, shortRef(ref), target)
    await this.screenshots(ref.id, result.annotations, remote)
    return result
  }

  async annotate(input: Omit<AnnotationInput, 'request_id'>) {
    const { ref, remote } = await this.locate(input.ref)
    const target = input.target ?? (ref.note ? undefined : ref.file)
    const command = { ...input, ref: shortRef(ref), target }
    return remote ? remote.annotate(command) : annotate(this.lib, command, this.author)
  }

  /** A process owns just its cursor. A handover drains the local inputs before following the same ID. */
  async *watch(input: string, options: WatchOptions = {}, ready?: () => void) {
    const signal = options.timeout ? AbortSignal.timeout(options.timeout * 1000) : undefined
    try {
      const found = await this.locate(input, signal)
      const { ref } = found
      let remote = found.remote
      let cursor: number | undefined
      while (!signal?.aborted) {
        const moved = !remote && this.lib.catalog.find(ref.id).remote
        const page = remote
          ? await remote.inputs(shortRef(ref), cursor, signal)
          : cursor !== undefined || moved
            ? this.lib.catalog.inputs(ref.id, cursor)
            : this.lib.inputs(ref)
        if (cursor === undefined) ready?.()
        cursor = page.cursor
        for (const item of page.inputs) {
          if (options.only && options.only !== item.type) continue
          if (ref.version && ref.version !== parseRef(item.ref).version) continue
          if (ref.note && (item.type !== 'reply' || ref.note !== parseRef(item.note_ref).note)) continue
          if (item.type === 'note') await this.screenshots(ref.id, item.notes, remote, signal)
          yield item
          if (options.once) return
        }
        if (moved) {
          remote = this.connect(moved)
          cursor = 0
        } else await setTimeout(remote ? 1000 : 250, undefined, { signal })
      }
    } catch (error) {
      if (!signal?.aborted) throw error
    }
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

  async trash(
    input: string,
    restore: boolean,
  ): Promise<ReturnType<Library['catalog']['trash']> & { server: string | null }> {
    const ref = parseRef(input)
    requireValue(!ref.version && !ref.note && !ref.file, 'INVALID_REF', 'Choose a whole Artifact.')
    const { catalog } = this.lib
    const source = this.localEntry(ref) ?? { id: ref.id, remote: ref.origin! }
    if (!source.remote) return { ...catalog.trash(source.id, restore), server: null }
    const item = await this.connect(source.remote).trash(source.id, restore)
    catalog.remember(item, source.remote)
    return { ...item, server: source.remote }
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
