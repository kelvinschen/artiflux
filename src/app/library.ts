import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { isIP } from 'node:net'
import { homedir, networkInterfaces } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import {
  type Artifact,
  type FileEntry,
  type Identity,
  namePattern,
  requireValue,
  type Version,
} from '../core/model.ts'
import { fixed, link, parseRef, type Ref, shortRef } from '../core/refs.ts'
import { views } from '../core/views.ts'
import { Catalog, checkDirectory, uid } from '../storage/catalog.ts'
import { createOnce, directory, inventory, workName } from '../storage/files.ts'
import { History } from '../storage/git.ts'
import { resolveImages } from './markdown.ts'
import type { Remote } from './remote.ts'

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
    url &&
      url.href === `${url.origin}/` &&
      (url.protocol === 'https:' ||
        (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))),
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
  const origin = env.ARTIFLUX_URL ? serverUrl(env.ARTIFLUX_URL) : new URL(`http://${authority}:${port}`).origin
  return { home, origin, shared, listen: { host, port } }
}

export function select(versions: Version[], version?: number | string) {
  const value =
    typeof version === 'string'
      ? versions.find((v) => v.commit === version)
      : version
        ? versions[version - 1]
        : versions.at(-1)
  requireValue(value, 'VERSION_NOT_FOUND', 'No such delivery. Check the version and Artifact ID.')
  return value
}

export interface DeliveryOptions {
  name?: string
  title?: string
  to?: string
  message?: string
}

export function validName(name: string) {
  requireValue(
    name.length <= 255 && namePattern.test(name),
    'INVALID_NAME',
    'Use lowercase English letters, digits and single hyphens, e.g. rail-night-seat-availability.',
  )
  return name
}

export function changes(before: FileEntry[], after: FileEntry[]) {
  const old = new Map(before.map((file) => [file.path, file.oid]))
  const changed = new Map<string, string>()
  for (const file of after) {
    if (old.get(file.path) !== file.oid) changed.set(file.path, old.has(file.path) ? 'modified' : 'added')
    old.delete(file.path)
  }
  for (const path of old.keys()) changed.set(path, 'deleted')
  return Object.fromEntries(changed)
}

export function receipt(
  origin: string,
  artifact: Identity,
  next: { version: number; commit: string; message: string; created: boolean },
  skipped: string[],
) {
  return {
    id: artifact.id,
    ref: fixed({ id: artifact.name, version: next.version }),
    message: next.message,
    created: next.created,
    skipped,
    url: link(origin, { id: artifact.name }),
  }
}

export function draftViews(dir: string, files: { path: string }[], title: string) {
  return views(files, title, (file) => readFileSync(join(dir, file.path), 'utf8'))
}

const day = 86400000

function touch(path: string) {
  const now = new Date(Date.now())
  utimesSync(path, now, now)
  return path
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
    this.catalog = new Catalog(this.home, this.origin)
    this.clean()
  }

  close() {
    this.catalog.close()
  }

  /** Visitors of a shared server never reach the directories of its machine. */
  directory({ directory }: Artifact) {
    return !this.shared && directory && existsSync(directory) ? directory : null
  }

  list(
    query = '',
    {
      size = false,
      trash = false,
      account,
      limit,
    }: { size?: boolean; trash?: boolean; account?: string; limit?: number } = {},
  ) {
    const matches = this.catalog.list(query, !this.shared, trash, account, limit)
    const heads = this.history.latest(matches.filter((a) => !a.remote))
    const artifacts = matches.map(({ open, ...artifact }) => {
      const { id, name, title, remote } = artifact
      const latest = heads.get(id)
      return {
        id,
        name,
        title: title ?? name,
        url: link(remote ?? this.origin, { id: name }),
        server: remote,
        deleted_at: artifact.deleted === null ? undefined : new Date(artifact.deleted).toISOString(),
        pinned: artifact.pinned,
        manageable: !this.shared || !account || artifact.owner === account,
        latest_ref: latest && fixed({ id: name, version: latest.version }),
        message: latest?.message,
        author: latest?.author,
        created_at: latest?.created_at,
        open_annotations: remote ? undefined : open,
        working_directory: this.directory(artifact),
        bytes: size && !remote ? this.history.size(id) : undefined,
      }
    })
    if (size) artifacts.sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0))
    return { artifacts }
  }

  preview(path: string) {
    const dir = directory(path, this.home)
    const skipped: string[] = []
    const files = inventory(dir, skipped)
    const bound = this.catalog.byDirectory(dir)
    const entries = draftViews(dir, files, bound?.title ?? bound?.name ?? basename(dir))
    const id = this.catalog.preview(dir)
    return { id, working_directory: dir, views: entries, skipped, url: `${this.origin}/preview/${id}` }
  }

  deliver(path: string, options: DeliveryOptions = {}, author = 'cli') {
    const dir = directory(path, this.home)
    const bound = this.catalog.byDirectory(dir)
    const to = options.to ? parseRef(options.to, this.origin) : undefined
    requireValue(
      !to?.note && !(to && options.name),
      'INVALID_REF',
      'Choose --name for a new Artifact or --to for a delivery.',
    )
    const current = to ? this.catalog.hosted(to.id) : bound
    checkDirectory(bound, options.name ? undefined : current?.id)
    requireValue(!current?.remote, 'SHARED', 'Deliver to the team server.')
    const name = options.name ?? workName(dir, this.home)
    requireValue(
      current || name,
      'NAME_REQUIRED',
      'Name this Artifact with --name NAME, or continue one with --to REF.',
    )
    const title = options.title?.trim()
    requireValue(
      options.title === undefined || (!current && title && title.length <= 255 && !/\p{Cc}/u.test(title)),
      'INVALID_TITLE',
      'Use --title with a short display title on first delivery.',
    )
    const item = current ?? { id: `af_${uid()}`, name: validName(name!), title: title ?? null }
    if (!current) this.catalog.checkName(item.name, item.id)
    const versions = current ? this.history.versions(item.id) : []
    if (to?.version) select(versions, to.version)
    this.history.capacity()
    const { files, skipped } = this.history.manifest(dir, true)
    const last = versions.at(-1)
    const previous = last?.commit ?? ''
    const same = last && !Object.keys(changes(this.history.files(previous), files)).length
    requireValue(
      same || !to?.version || last?.version === to.version,
      'CONFLICT',
      `Check ${item.name}/v${last?.version} first.`,
    )
    const next = same ? { ...last, created: false } : this.prepare(files, last, author, options.message)
    this.catalog.delivered(item, dir, next.commit, () => this.history.advance(item.id, next.commit, previous))
    return receipt(this.origin, item, next, skipped)
  }

  prepare(files: FileEntry[], last: Version | undefined, author: string, description?: string) {
    this.history.views(files, '')
    const message = description?.trim() ?? ''
    const commit = this.history.prepare(files, last?.commit ?? '', message, author)
    return { version: (last?.version ?? 0) + 1, message, commit, created: true }
  }

  clean() {
    if (this.catalog.expire((id) => this.history.remove(id))) this.history.tidy()
    const root = join(this.home, 'cache')
    const last = statSync(root, { throwIfNoEntry: false })
    if (!last || last.mtimeMs > Date.now() - day) return
    for (const name of ['snapshots', 'screenshots']) {
      const folder = join(root, name)
      if (!existsSync(folder)) continue
      for (const entry of readdirSync(folder, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue
        const dir = join(folder, entry.name)
        const lastUse = statSync(dir, { throwIfNoEntry: false })
        if (lastUse && lastUse.mtimeMs <= Date.now() - 7 * day) rmSync(dir, { recursive: true, force: true })
      }
    }
    touch(root)
  }

  menu(key: string) {
    return { versions: this.history.versions(this.catalog.hosted(key).id) }
  }

  inputs(ref: Ref, after?: number) {
    const { id } = this.catalog.hosted(ref.id)
    if (after === undefined) {
      if (ref.version) select(this.history.versions(id), ref.version)
      if (ref.note) this.catalog.notes(id, undefined, ref.note)
    }
    return this.catalog.inputs(id, after)
  }

  revision(ref: Ref) {
    const { id, name, title } = this.catalog.hosted(ref.id)
    const versions = this.history.versions(id)
    const note = ref.note ? this.catalog.notes(id, undefined, ref.note)[0] : undefined
    const current = select(versions, note?.commit ?? ref.version)
    const files = this.history.files(current.commit)
    if (note) resolveImages(this.history, [note], () => files)
    return {
      artifact: { id, name, title },
      versions,
      current,
      files,
      views: this.history.views(files, title ?? name),
      note: note && { target: note.target, positions: note.positions, screenshot: note.screenshot },
    }
  }

  async screenshotFile(id: string, note: string, remote?: Remote, signal?: AbortSignal) {
    requireValue(
      /^af_[a-f0-9]{24}$/.test(id) && /^[1-9]\d*$/.test(note),
      'INVALID_REF',
      'Invalid screenshot address.',
    )
    const cached = join(this.home, 'cache', 'screenshots', id, `${note}.png`)
    if (!existsSync(cached)) {
      const png = remote ? await remote.screenshot(id, note, signal) : this.catalog.screenshot(id, note)
      createOnce(cached, (path) => writeFileSync(path, png, { mode: 0o400 }))
    }
    touch(dirname(cached))
    return cached
  }

  async show(ref: Ref, paths: string[], remote?: Remote) {
    const origin = remote?.url ?? this.origin
    const { files, versions, artifact, current, note, views } = remote
      ? await remote.revision(shortRef(ref))
      : this.revision(ref)
    const { id, name, title } = artifact
    const local = this.catalog.find(id)
    const { version, commit, message, author } = current
    const byPath = new Map(files.map((file) => [file.path, file]))
    const anchor = note?.target ?? ref.file
    const requested = new Set(paths.length ? paths : anchor ? [anchor] : [])
    if (note && !paths.length)
      for (const p of note.positions) {
        for (const node of p.type === 'canvas_region' ? (p.nodes ?? []) : p.node ? [p.node] : []) {
          if (node.file) requested.add(node.file)
          if (node.page) requested.add(node.page.path)
        }
        if (p.type === 'markdown_image') requested.add(p.image)
      }
    const materialize = async () =>
      touch(remote ? await remote.snapshot(this.home, id, current) : this.history.materialize(commit))
    const work = local.directory
    if (
      !this.shared &&
      !ref.version &&
      !ref.note &&
      !requested.size &&
      work &&
      workName(work, this.home) &&
      !existsSync(work)
    ) {
      const original = await materialize()
      createOnce(work, (path) => {
        requireValue(
          realpathSync(dirname(work)) === dirname(work),
          'INVALID_DIRECTORY',
          'The work directory moved.',
        )
        cpSync(original, path, { recursive: true })
        for (const file of files) chmodSync(join(path, file.path), 0o600)
      })
    }
    let snapshot = ref.note ? await materialize() : undefined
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
        snapshot ??= await materialize()
        originals.push({ path, size: file.size, snapshot_file: join(snapshot, path) })
      } else {
        const prefix = path.endsWith('/') ? path : `${path}/`
        const entries = children(prefix)
        requireValue(entries.length, 'FILE_NOT_FOUND', `Unknown path: ${path}`)
        directories.push({ path: prefix, entries })
      }
    }
    const screenshot_file = note?.screenshot ? await this.screenshotFile(id, ref.note!, remote) : undefined
    return {
      id,
      ref: fixed({ id: name, version }),
      latest_ref: fixed({ id: name, version: versions.length }),
      name,
      title: title ?? name,
      views,
      message,
      author,
      working_directory: this.directory(local),
      ...(ref.version || ref.note
        ? {}
        : {
            undelivered_changes: this.history.changed(local, files),
            versions: versions.map((v) => ({
              ref: fixed({ id: name, version: v.version }),
              message: v.message,
              author: v.author,
              created_at: v.created_at,
            })),
          }),
      url: link(origin, { ...ref, id: name, file: ref.note ? undefined : anchor }),
      file_count: files.length,
      ...(note ? { target: note.target, positions: note.positions } : {}),
      ...(screenshot_file ? { screenshot_file } : {}),
      root: children(''),
      ...(snapshot ? { snapshot_directory: snapshot } : {}),
      ...(directories.length ? { directories } : {}),
      ...(originals.length ? { files: originals } : {}),
    }
  }

  diff(from: string, to: string) {
    const a = parseRef(from, this.origin)
    const b = parseRef(to, this.origin)
    const { id, name } = this.catalog.hosted(a.id)
    requireValue(
      id === this.catalog.hosted(b.id).id && !a.note && !b.note,
      'INVALID_DIFF',
      'Compare two versions of the same Artifact.',
    )
    const left = fixed({ ...a, id: name })
    const right = fixed({ ...b, id: name })
    const history = this.history.versions(id)
    const changes = this.history.diff(select(history, a.version).commit, select(history, b.version).commit)
    return { from: left, to: right, changes }
  }
}
