import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { isIP } from 'node:net'
import { homedir, networkInterfaces } from 'node:os'
import { join, resolve } from 'node:path'
import { entry, requireValue, type Version } from '../core/model.ts'
import { fixed, link, parseRef, type Ref } from '../core/refs.ts'
import { Catalog } from '../storage/catalog.ts'
import { createOnce, directory, inventory } from '../storage/files.ts'
import { History } from '../storage/git.ts'

/** There is no login, so only an explicit choice opens the service beyond this machine. */
export function serviceHost(host = '127.0.0.1') {
  const local = Object.values(networkInterfaces()).flatMap((entries) => (entries ?? []).map((n) => n.address))
  requireValue(
    isIP(host) && local.includes(host),
    'INVALID_HOST',
    'Use an IP address assigned to this machine for ARTIFLUX_HOST.',
  )
  return host
}

function config() {
  const port = Number(process.env.ARTIFLUX_PORT || 4319)
  requireValue(Number.isInteger(port) && port > 0 && port <= 65535, 'INVALID_PORT', 'Set a valid ARTIFLUX_PORT.')
  const home = resolve(process.env.ARTIFLUX_HOME || join(homedir(), '.artiflux'))
  const host = serviceHost(process.env.ARTIFLUX_HOST || undefined)
  const authority = isIP(host) === 6 ? `[${host}]` : host
  return { home, origin: new URL(`http://${authority}:${port}`).origin }
}

export function select(versions: Version[], version?: number) {
  const value = version ? versions[version - 1] : versions.at(-1)
  requireValue(value, 'VERSION_NOT_FOUND', 'No such delivery. Check the version and Artifact ID.')
  return value
}

export class Library {
  readonly home: string
  readonly origin: string
  readonly catalog: Catalog
  readonly history: History

  constructor(options = config()) {
    mkdirSync(options.home, { recursive: true, mode: 0o700 })
    this.home = realpathSync(options.home)
    this.origin = options.origin
    this.history = new History(this.home)
    this.catalog = new Catalog(this.home)
  }

  close() {
    this.catalog.close()
  }

  list(query = '') {
    const matches = this.catalog.list(query)
    const heads = this.history.latest(matches)
    const artifacts = matches.flatMap(({ id, name, directory, open }) => {
      const latest = heads.get(id)
      if (!latest) return []
      return [
        {
          id,
          name,
          latest_ref: `${id}@${latest.version}`,
          message: latest.message,
          created_at: latest.created_at,
          open_annotations: open,
          review: this.catalog.review(id, latest.commit),
          working_directory: existsSync(directory) ? directory : null,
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
  deliver(path: string, message?: string, file?: string, to?: string) {
    const dir = directory(path, this.home)
    const artifact = to
      ? this.catalog.rebind(parseRef(to, this.origin).id, dir, (id) => this.history.head(id) !== '')
      : this.catalog.register(dir)
    const { version, ...result } = this.history.deliver(artifact, message?.trim(), file)
    const ref = { id: artifact.id, version, file }
    return { ref: fixed(ref), ...result, url: link(this.origin, ref) }
  }

  async menu(id: string) {
    const artifact = this.catalog.find(id)
    const versions = this.history.versions(id)
    const last = versions.at(-1)
    const changes = last ? this.history.changes(last.commit) : {}
    return {
      versions: versions.map((v) => ({ ...v, changes: changes[v.commit] })),
      draft: !last || (await this.history.changed(artifact, this.history.files(last.commit))),
    }
  }

  revision(ref: Ref) {
    const artifact = this.catalog.find(ref.id)
    const versions = this.history.versions(ref.id)
    const current = select(versions, ref.version)
    return { artifact, versions, current, files: this.history.files(current.commit) }
  }

  async show(input: string, paths: string[]) {
    const ref = parseRef(input, this.origin)
    const { files, versions, artifact, current } = this.revision(ref)
    const { id, directory, name } = artifact
    const { version, commit, message } = current
    const byPath = new Map(files.map((file) => [file.path, file]))
    const note = ref.note ? this.catalog.notes(id, commit, ref.note)[0] : undefined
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
      screenshot_file = createOnce(join(this.home, 'cache', 'screenshots', `${note.id}.png`), (path) =>
        writeFileSync(path, this.catalog.screenshot(note.id), { mode: 0o400 }),
      )
    }
    return {
      ref: fixed({ id, version }),
      latest_ref: `${id}@${versions.at(-1)!.version}`,
      name,
      entry: entry(files),
      message,
      working_directory: existsSync(directory) ? directory : null,
      ...(ref.version
        ? {}
        : {
            undelivered_changes: await this.history.changed(artifact, files),
            versions: versions.map((v) => ({
              ref: fixed({ id, version: v.version }),
              message: v.message,
              created_at: v.created_at,
            })),
          }),
      url: link(this.origin, { ...ref, version, file: anchor }),
      file_count: files.length,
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
    requireValue(a.id === b.id && !a.note && !b.note, 'INVALID_DIFF', 'Compare two versions of the same Artifact.')
    const left = fixed(a)
    const right = fixed(b)
    this.catalog.find(a.id)
    const history = this.history.versions(a.id)
    const changes = this.history.diff(select(history, a.version).commit, select(history, b.version).commit)
    return { from: left, to: right, changes, url: link(this.origin, b, a.version) }
  }
}
