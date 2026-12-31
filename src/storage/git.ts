import { execFile, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { chmodSync, existsSync, mkdirSync, mkdtempDisposableSync, statfsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { type Artifact, type FileEntry, Problem, requireValue, signed, type Version } from '../core/model.ts'
import { createOnce, included, inventory, unchanged, type WorkFile } from './files.ts'

const branch = (id: string) => `refs/heads/artifacts/${id}`
const emptyTree = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
const packLimit = 1024 * 1024 * 1024
const split = (bytes: Buffer) => bytes.toString('utf8').split('\0').slice(0, -1)

export class History {
  readonly repo: string
  readonly env: NodeJS.ProcessEnv

  constructor(home: string) {
    this.repo = join(home, 'history.git')
    this.env = {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      LC_ALL: 'C',
      GIT_DIR: this.repo,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
      // Searching large files for deltas would take several times their size in memory.
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'core.bigFileThreshold',
      GIT_CONFIG_VALUE_0: '32m',
      GIT_AUTHOR_EMAIL: 'local@artiflux.invalid',
      GIT_COMMITTER_NAME: 'Artiflux',
      GIT_COMMITTER_EMAIL: 'local@artiflux.invalid',
    }
    createOnce(this.repo, (path) =>
      this.git(['init', '--bare', '--quiet', '--template=', '--initial-branch=main', path]),
    )
  }

  private git(args: string[], input?: string | Buffer, env?: NodeJS.ProcessEnv): Buffer {
    const result = spawnSync('git', args, {
      env: { ...this.env, ...env },
      input,
      maxBuffer: 64 * 1024 * 1024,
    })
    if (result.status !== 0) {
      if (args[0] === 'update-ref' && result.stderr?.toString().includes('cannot lock ref'))
        throw new Problem('CONFLICT', 'Another delivery changed the branch. Recheck the current version.')
      throw new Problem('GIT_ERROR', result.error?.message ?? result.stderr.toString().trim())
    }
    return result.stdout
  }

  head(id: string) {
    return this.git(['for-each-ref', '--format=%(objectname)', branch(id)])
      .toString()
      .trim()
  }

  // Count first-parent histories in one Git walk, including heads that share commits.
  latest(artifacts: Artifact[]) {
    const heads = new Map<string, Omit<Version, 'version'>>()
    if (!artifacts.length) return new Map<string, Version>()
    const wanted = new Set(artifacts.map((a) => a.id))
    const refs = this.git([
      'for-each-ref',
      '--format=%(refname:strip=3)%00%(objectname)%00%(committerdate:unix)%00%(authorname)%00%(contents:subject)',
      'refs/heads/artifacts/',
    ])
    for (const row of refs.toString().trim().split('\n')) {
      const [id, commit, time, author, message] = row.split('\0')
      if (wanted.has(id))
        heads.set(id, { commit, message, author, created_at: new Date(Number(time) * 1000).toISOString() })
    }
    const heights = new Map<string, number>()
    if (!heads.size) return new Map<string, Version>()
    const parents = this.git(
      ['rev-list', '--first-parent', '--parents', '--topo-order', '--reverse', '--stdin'],
      `${[...heads.values()].map((head) => head.commit).join('\n')}\n`,
    )
    for (const row of parents.toString().trim().split('\n')) {
      const [commit, parent] = row.split(' ')
      heights.set(commit, (heights.get(parent) ?? 0) + 1)
    }
    return new Map([...heads].map(([id, head]) => [id, { ...head, version: heights.get(head.commit)! }]))
  }

  versions(id: string) {
    const head = this.head(id)
    const versions: Version[] = []
    if (!head) return versions
    const fields = split(
      this.git(['log', '--first-parent', '--reverse', '-z', '--format=%H%x00%ct%x00%an%x00%B', head]),
    )
    for (let i = 0; i < fields.length; i += 4) {
      versions.push({
        version: versions.length + 1,
        commit: fields[i],
        created_at: new Date(Number(fields[i + 1]) * 1000).toISOString(),
        author: fields[i + 2],
        message: fields[i + 3].trim(),
      })
    }
    return versions
  }

  // Read all changes in one traversal, including deletions and subsequent re-additions.
  changes(head: string) {
    const fields = split(
      this.git([
        'log',
        '--first-parent',
        '--root',
        '--no-renames',
        '--name-status',
        '-z',
        '--format=%x00%H',
        head,
      ]),
    )
    const changes: Record<string, { path: string; status: string }[]> = {}
    for (let i = 0; i < fields.length; ) {
      const commit = fields[i + 1]
      i += 2
      const files: { path: string; status: string }[] = []
      changes[commit] = files
      while (fields[i]) files.push({ status: fields[i++].trim(), path: fields[i++] })
    }
    return changes
  }

  files(commit: string): FileEntry[] {
    return split(this.git(['ls-tree', '-rlz', '--full-tree', commit])).map((record) => {
      const tab = record.indexOf('\t')
      const [, , oid, size] = record.slice(0, tab).split(/ +/)
      return { path: record.slice(tab + 1), oid, size: Number(size) }
    })
  }

  diff(from: string, to: string) {
    const fields = split(this.git(['diff-tree', '--no-renames', '-r', '--name-status', '-z', from, to]))
    const entries: [string, string][] = []
    for (let i = 0; i < fields.length; i += 2) {
      const status = fields[i] === 'A' ? 'added' : fields[i] === 'D' ? 'deleted' : 'modified'
      entries.push([fields[i + 1], status])
    }
    return Object.fromEntries(entries)
  }

  blob(oid: string) {
    return this.git(['cat-file', 'blob', oid])
  }

  tree(commit: string) {
    return this.git(['rev-parse', `${commit}^{tree}`])
      .toString()
      .trim()
  }

  size(id: string) {
    const head = this.head(id)
    return head ? Number(this.git(['rev-list', '--objects', '--disk-usage', head])) : 0
  }

  /** Extract the whole delivery, so a page still finds its styles and images. */
  materialize(commit: string, destination = join(dirname(this.repo), 'cache', 'snapshots', commit)) {
    return createOnce(destination, (path) => {
      const index = { GIT_INDEX_FILE: `${path}.index` }
      mkdirSync(path)
      this.git(['read-tree', commit], undefined, index)
      this.git([`--work-tree=${path}`, 'checkout-index', '--all'], undefined, index)
      for (const file of inventory(path)) chmodSync(join(path, file.path), 0o444)
    })
  }

  /** The number a commit carries as a version, even after its branch was rewritten. */
  number(commit: string) {
    return Number(this.git(['rev-list', '--first-parent', '--count', commit]))
  }

  contains(head: string, commit: string) {
    try {
      this.git(['merge-base', '--is-ancestor', commit, head])
      return true
    } catch {
      return false
    }
  }

  private commit(tree: string, parent: string, message: string, env: NodeJS.ProcessEnv) {
    return this.git(['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-F', '-'], `${message}\n`, env)
      .toString()
      .trim()
  }

  /** Rebuild the history under names a server will vouch for. Repeating it gives the same commits. */
  sign(versions: Version[], name: string) {
    let head = ''
    for (const { commit, message, author, created_at } of versions) {
      const date = `@${Date.parse(created_at) / 1000} +0000`
      head = this.commit(`${commit}^{tree}`, head, message, {
        GIT_AUTHOR_NAME: signed(name, author),
        GIT_AUTHOR_DATE: date,
        GIT_COMMITTER_DATE: date,
      })
    }
    return head
  }

  /** A commit transfers the full history. A tree transfers only one snapshot. */
  pack(head: string): Readable {
    const args = ['pack-objects', '--revs', '--stdout', '--delta-base-offset', '-q']
    const child = spawn('git', args, { env: this.env, stdio: ['pipe', 'pipe', 'ignore'] })
    child.on('error', (error) => child.stdout.destroy(error))
    child.stdin.on('error', () => {})
    child.stdin.end(`${head}\n`)
    return child.stdout
  }

  /** Store a received pack. Nothing refers to its objects until `check` and `advance`. */
  async unpack(pack: Readable) {
    const args = ['index-pack', '--stdin', '--fix-thin', '--strict', `--max-input-size=${packLimit}`]
    const child = spawn('git', args, { env: this.env, stdio: ['pipe', 'ignore', 'pipe'] })
    let reason = ''
    child.stderr.setEncoding('utf8').on('data', (text) => {
      reason += text
    })
    const [[status]] = await Promise.all([once(child, 'close'), pipeline(pack, child.stdin).catch(() => {})])
    requireValue(status === 0, 'INVALID_PACK', `The transfer was incomplete or invalid. ${reason.trim()}`)
  }

  /** A single series of deliveries signed by the sender, or a single plain snapshot tree. */
  check(head: string, name?: string) {
    const refuse = 'The received history is not a plain series of deliveries.'
    if (!name) {
      const rows = split(this.git(['ls-tree', '-rz', head]))
      requireValue(
        rows.length &&
          rows.every(
            (row) =>
              row.startsWith('100644 blob ') &&
              row
                .slice(row.indexOf('\t') + 1)
                .split('/')
                .every(included),
          ),
        'INVALID_PACK',
        refuse,
      )
      return
    }
    const format = '--format=%x00%H%x00%P%x00%T%x00%ct%x00%an'
    const fields = split(
      this.git(['log', '--topo-order', '--reverse', '--root', '--no-renames', '--raw', '-z', format, head]),
    )
    let parent = ''
    for (let i = 0; i < fields.length; ) {
      const [, commit, parents, tree, time, author] = fields.slice(i, i + 6)
      i += 6
      requireValue(
        parents === parent && tree !== emptyTree && Number(time) * 1000 <= Date.now() + 86_400_000,
        'INVALID_PACK',
        refuse,
      )
      requireValue(
        author.startsWith(`${name}/`),
        'DENIED',
        `This delivery is signed by ${author}, but the token belongs to ${name}. Sign in again.`,
      )
      // Unchanged files passed this check with the delivery that added them.
      while (fields[i]) {
        const [, mode] = fields[i++].trim().split(' ')
        const path = fields[i++]
        requireValue(
          mode === '000000' || (mode === '100644' && path.split('/').every(included)),
          'INVALID_PACK',
          refuse,
        )
      }
      parent = commit
    }
    requireValue(parent === head, 'INVALID_PACK', refuse)
    this.git(['rev-list', '--objects', '--quiet', head])
  }

  /** Move the branch. With `previous`, only if nobody else has. Empty means it must not exist yet. */
  advance(id: string, commit: string, previous?: string) {
    this.git(['update-ref', branch(id), commit, ...(previous === undefined ? [] : [previous])])
  }

  remove(id: string) {
    this.git(['update-ref', '-d', branch(id)])
  }

  /** Pushes leave one pack each. Git decides when merging them is worth it and keeps recent loose ends. */
  tidy() {
    spawn('git', ['gc', '--auto', '--quiet'], { env: this.env, stdio: 'ignore' }).on('error', () => {})
  }

  private paths(directory: string, files: WorkFile[]) {
    return `${files.map((file) => JSON.stringify(join(directory, file.path))).join('\n')}\n`
  }

  // Only the last inspected directory stays hot. Menu checks never write Git objects.
  private checked = new Map<string, { stamp: string; oid: string }>()
  async changed({ directory }: Artifact, latest: FileEntry[]) {
    if (!directory || !existsSync(directory)) return false
    let files: WorkFile[]
    try {
      files = inventory(directory)
    } catch (error) {
      if (error instanceof Problem && error.code === 'EMPTY') return true
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return existsSync(directory)
      throw error
    }
    if (files.length !== latest.length) return true
    const delivered = new Map(latest.map((f) => [f.path, f]))
    if (files.some((f) => delivered.get(f.path)?.size !== f.size)) return true
    const key = (f: WorkFile) => join(directory, f.path)
    const previous = this.checked
    const changed = files.filter((f) => previous.get(key(f))?.stamp !== f.stamp)
    if (changed.length) {
      const ids = await new Promise<string[]>((resolve, reject) => {
        const child = execFile(
          'git',
          ['hash-object', '--no-filters', '--stdin-paths'],
          { env: this.env, maxBuffer: 64 * 1024 * 1024 },
          (error, out) => {
            if (error) reject(new Problem('GIT_ERROR', error.message))
            else resolve(out.trim().split('\n'))
          },
        )
        child.stdin!.on('error', reject).end(this.paths(directory, changed))
      }).catch((error) => {
        // A rename or removal between inventory and hash-object is itself a draft change.
        if (changed.some((f) => !existsSync(key(f)))) return null
        throw error
      })
      if (!ids) return true
      const next = new Map(files.map((f) => [key(f), previous.get(key(f))!]))
      changed.forEach((f, i) => {
        next.set(key(f), { stamp: f.stamp, oid: ids[i] })
      })
      this.checked = next
    }
    return files.some((f) => this.checked.get(key(f))?.oid !== delivered.get(f.path)!.oid)
  }

  /** Remote deliveries only need object IDs here. The owning store writes the blobs. */
  manifest(directory: string, file?: string, store = false) {
    const skipped: string[] = []
    const files = inventory(directory, skipped)
    requireValue(
      file === undefined || files.some((f) => f.path === file),
      'FILE_NOT_FOUND',
      `Unknown entry file: ${file}`,
    )
    const ids = this.git(
      ['hash-object', ...(store ? ['-w'] : []), '--no-filters', '--stdin-paths'],
      this.paths(directory, files),
    )
      .toString()
      .trim()
      .split('\n')
    requireValue(
      ids.length === files.length && unchanged(files, inventory(directory)),
      'CONFLICT',
      'The working directory changed during delivery. Retry once the files are stable.',
    )
    return { files: files.map(({ path, size }, i) => ({ path, size, oid: ids[i] })), skipped }
  }

  storeBlob(bytes: Buffer) {
    return this.git(['hash-object', '-w', '--stdin'], bytes).toString().trim()
  }

  capacity() {
    const { bavail, bsize } = statfsSync(this.repo)
    requireValue(bavail * bsize >= 5 * 1024 ** 3, 'NO_SPACE', 'Less than 5 GiB free. Check artiflux list --size.')
  }

  prepare(files: FileEntry[], previous: string, message: string, author: string) {
    using staging = mkdtempDisposableSync(join(this.repo, 'index-'))
    const index = { GIT_INDEX_FILE: join(staging.path, 'index') }
    const records = files.map((file) => `100644 ${file.oid}\t${file.path}\0`).join('')
    this.git(['update-index', '-z', '--index-info'], records, index)
    const tree = this.git(['write-tree'], undefined, index).toString().trim()
    return this.commit(tree, previous, message, { GIT_AUTHOR_NAME: author })
  }
}
