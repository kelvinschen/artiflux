import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { isIP } from 'node:net'
import { homedir, networkInterfaces } from 'node:os'
import { join, resolve } from 'node:path'
import { type Annotation, type Artifact, entry, requireValue, type Version } from '../core/model.ts'
import { fixed, link, parseRef, type Ref } from '../core/refs.ts'
import { Catalog } from '../storage/catalog.ts'
import { createOnce, directory, inventory } from '../storage/files.ts'
import { History } from '../storage/git.ts'

/** Without a login, only an explicit choice opens the service beyond this machine. */
export function serviceHost(host = '127.0.0.1') {
  const local = Object.values(networkInterfaces()).flatMap((entries) => (entries ?? []).map((n) => n.address))
  requireValue(
    isIP(host) && local.includes(host),
    'INVALID_HOST',
    'Use an IP address assigned to this machine for ARTIFLUX_HOST.',
  )
  return host
}

/** The bare origin of a server, as people reach it. */
export function serverUrl(value: string) {
  const url = URL.parse(value)
  requireValue(
    url && /^https?:$/.test(url.protocol) && url.href === `${url.origin}/`,
    'INVALID_URL',
    'Use an address such as https://artiflux.example.com, without a path.',
  )
  return url.origin
}

/** A public address makes this a shared server: visitors sign in, and links use that address. */
export function config(env = process.env) {
  const port = Number(env.ARTIFLUX_PORT || 4319)
  requireValue(Number.isInteger(port) && port > 0 && port <= 65535, 'INVALID_PORT', 'Set a valid ARTIFLUX_PORT.')
  const home = resolve(env.ARTIFLUX_HOME || join(homedir(), '.artiflux'))
  const shared = Boolean(env.ARTIFLUX_URL)
  const host = (shared && env.ARTIFLUX_HOST) || serviceHost(env.ARTIFLUX_HOST || undefined)
  requireValue(isIP(host), 'INVALID_HOST', 'Use an IP address for ARTIFLUX_HOST.')
  const authority = isIP(host) === 6 ? `[${host}]` : host
  const origin = serverUrl(env.ARTIFLUX_URL || `http://${authority}:${port}`)
  return { home, origin, shared, listen: { host, port } }
}

export function select(versions: Version[], version?: number) {
  const value = version ? versions[version - 1] : versions.at(-1)
  requireValue(value, 'VERSION_NOT_FOUND', 'No such delivery. Check the version and Artifact ID.')
  return value
}

export function receipt(
  origin: string,
  id: string,
  next: { version: number; message: string; created: boolean; skipped: string[] },
  file?: string,
) {
  const ref = { id, version: next.version, file }
  const { message, created, skipped } = next
  return { ref: fixed(ref), message, created, skipped, url: link(origin, ref) }
}

export class Library {
  readonly home: string
  readonly origin: string
  readonly shared: boolean
  readonly catalog: Catalog
  readonly history: History

  constructor(options: { home: string; origin: string; shared?: boolean } = config()) {
    mkdirSync(options.home, { recursive: true, mode: 0o700 })
    this.home = realpathSync(options.home)
    this.origin = options.origin
    this.shared = options.shared ?? false
    this.history = new History(this.home)
    this.catalog = new Catalog(this.home)
  }

  close() {
    this.catalog.close()
  }

  /** Visitors of a shared server never reach the directories of its machine. */
  directory({ directory }: Artifact) {
    return !this.shared && directory && existsSync(directory) ? directory : null
  }

  list(query = '') {
    const matches = this.catalog.list(query, !this.shared)
    const heads = this.history.latest(matches)
    const artifacts = matches.flatMap(({ open, ...artifact }) => {
      const { id, name } = artifact
      const latest = heads.get(id)
      if (!latest) return []
      return [
        {
          id,
          name,
          latest_ref: `${id}@${latest.version}`,
          message: latest.message,
          author: latest.author,
          created_at: latest.created_at,
          open_annotations: open,
          review: this.catalog.review(id, latest.commit),
          working_directory: this.directory(artifact),
        },
      ]
    })
    return { artifacts }
  }

  preview(path: string) {
    const dir = directory(path, this.home)
    const skipped: string[] = []
    const files = inventory(dir, skipped)
    const { id } = this.catalog.register(dir)
    return { id, working_directory: dir, entry: entry(files), skipped, url: `${this.origin}/preview/${id}` }
  }

  /** `to` continues an existing Artifact from this directory, e.g. after a move or in another worktree. */
  claim(path: string, to?: string) {
    const dir = directory(path, this.home)
    // A directory without files must not take an Artifact over.
    inventory(dir)
    const artifact = to
      ? this.catalog.rebind(to, dir, (id) => this.history.head(id) !== '')
      : this.catalog.register(dir)
    return { artifact, dir }
  }

  deliver(path: string, message?: string, file?: string, author = 'cli') {
    const { artifact, dir } = this.claim(path)
    const { id } = this.catalog.hosted(artifact.id)
    const next = this.history.prepare(artifact, dir, author, message?.trim(), file)
    if (next.created) this.catalog.write(id, () => this.history.advance(id, next.commit, next.previous))
    return receipt(this.origin, id, next, file)
  }

  /** Drop an Artifact with its whole history and feedback. */
  remove(id: string) {
    this.catalog.remove(id)
    for (const { commit } of this.history.versions(id))
      rmSync(join(this.home, 'cache', 'snapshots', commit), { recursive: true, force: true })
    this.history.remove(id)
  }

  /** Take over a history that a client pushed. Its objects are already here. */
  receive(id: string, name: string, head: string, base: string, sender: string) {
    const current = this.history.head(id)
    // The client may repeat a push whose receipt got lost.
    const repeated = current === head
    if (!repeated) {
      requireValue(current === base, 'CONFLICT', 'Someone else delivered in the meantime. Deliver again.')
      this.history.check(head, base, sender)
    }
    this.catalog.follow(id, name, null)
    if (!repeated) {
      this.history.advance(id, head, base)
      this.history.tidy()
    }
    return { commit: head }
  }

  async menu(id: string) {
    const artifact = this.catalog.find(id)
    const versions = this.history.versions(id)
    const last = versions.at(-1)
    const changes = last ? this.history.changes(last.commit) : {}
    return {
      versions: versions.map((v) => ({ ...v, changes: changes[v.commit] })),
      draft: !this.shared && (!last || (await this.history.changed(artifact, this.history.files(last.commit)))),
    }
  }

  revision(ref: Ref) {
    const artifact = this.catalog.find(ref.id)
    const versions = this.history.versions(ref.id)
    const current = select(versions, ref.version)
    return { artifact, versions, current, files: this.history.files(current.commit) }
  }

  /** `published` supplies what only the server of a published Artifact knows. */
  async show(
    input: string,
    paths: string[],
    published?: { origin: string; note?: Annotation; screenshot?: Uint8Array },
  ) {
    const origin = published?.origin ?? this.origin
    const ref = parseRef(input, origin)
    const { files, versions, artifact, current } = this.revision(ref)
    const { id, name } = artifact
    const { version, commit, message, author } = current
    const byPath = new Map(files.map((file) => [file.path, file]))
    const note = published ? published.note : ref.note ? this.catalog.notes(id, commit, ref.note)[0] : undefined
    const anchor = note?.target ?? ref.file
    const requested = paths.length ? paths : anchor ? [anchor] : []
    let snapshot: string | undefined
    const children = (prefix: string) => [
      ...new Set(
        files
          .filter((f) => f.path.startsWith(prefix))
          .map((f) => f.path.slice(prefix.length).replace(/\/.*/, '/')),
      ),
    ]
    const directories = []
    const originals = []
    for (const path of requested) {
      const file = byPath.get(path)
      if (file) {
        snapshot ??= this.history.materialize(commit)
        originals.push({ path, size: file.size, snapshot_file: join(snapshot, path) })
      } else {
        const prefix = path.endsWith('/') ? path : `${path}/`
        const entries = children(prefix)
        requireValue(entries.length, 'FILE_NOT_FOUND', `Unknown path: ${path}`)
        directories.push({ path: prefix, entries })
      }
    }
    let screenshot_file: string | undefined
    if (note?.screenshot) {
      screenshot_file = createOnce(join(this.home, 'cache', 'screenshots', `${ref.note}.png`), (path) =>
        writeFileSync(path, published?.screenshot ?? this.catalog.screenshot(ref.note!), { mode: 0o400 }),
      )
    }
    return {
      ref: fixed({ id, version }),
      latest_ref: `${id}@${versions.at(-1)!.version}`,
      name,
      entry: entry(files),
      message,
      author,
      working_directory: this.directory(artifact),
      ...(ref.version
        ? {}
        : {
            undelivered_changes: await this.history.changed(artifact, files),
            versions: versions.map((v) => ({
              ref: fixed({ id, version: v.version }),
              message: v.message,
              author: v.author,
              created_at: v.created_at,
            })),
          }),
      url: link(origin, { ...ref, version, file: anchor }),
      file_count: files.length,
      ...(screenshot_file ? { screenshot_file } : {}),
      root: children(''),
      ...(snapshot ? { snapshot_directory: snapshot } : {}),
      ...(directories.length ? { directories } : {}),
      ...(originals.length ? { files: originals } : {}),
    }
  }

  diff(from: string, to: string, origin = this.origin) {
    const a = parseRef(from, origin)
    const b = parseRef(to, origin)
    requireValue(a.id === b.id && !a.note && !b.note, 'INVALID_DIFF', 'Compare two versions of the same Artifact.')
    const left = fixed(a)
    const right = fixed(b)
    this.catalog.find(a.id)
    const history = this.history.versions(a.id)
    const changes = this.history.diff(select(history, a.version).commit, select(history, b.version).commit)
    return { from: left, to: right, changes, url: link(origin, b, a.version) }
  }
}
