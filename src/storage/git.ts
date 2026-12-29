import { execFile, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { type Artifact, type FileEntry, Problem, requireValue, type Version } from '../core/model.ts'
import { createOnce, inventory, unchanged, type WorkFile } from './files.ts'

const branch = (id: string) => `refs/heads/artifacts/${id}`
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
      GIT_AUTHOR_NAME: 'Artiflux',
      GIT_AUTHOR_EMAIL: 'local@artiflux.invalid',
      GIT_COMMITTER_NAME: 'Artiflux',
      GIT_COMMITTER_EMAIL: 'local@artiflux.invalid',
    }
    createOnce(this.repo, (path) =>
      this.git(['init', '--bare', '--quiet', '--template=', '--initial-branch=main', path]),
    )
  }

  private git(args: string[], input?: string, index?: string): Buffer {
    const result = spawnSync('git', args, {
      env: index ? { ...this.env, GIT_INDEX_FILE: index } : this.env,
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
      '--format=%(refname:strip=3)%00%(objectname)%00%(committerdate:unix)%00%(contents:subject)',
      'refs/heads/artifacts/',
    ])
    for (const row of refs.toString().trim().split('\n')) {
      const [id, commit, time, message] = row.split('\0')
      if (wanted.has(id))
        heads.set(id, { commit, message, created_at: new Date(Number(time) * 1000).toISOString() })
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
    const fields = split(this.git(['log', '--first-parent', '--reverse', '-z', '--format=%H%x00%ct%x00%B', head]))
    for (let i = 0; i < fields.length; i += 3) {
      versions.push({
        version: versions.length + 1,
        commit: fields[i],
        created_at: new Date(Number(fields[i + 1]) * 1000).toISOString(),
        message: fields[i + 2].trim(),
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

  /** Extract the whole delivery, so a page still finds its styles and images. */
  materialize(commit: string) {
    return createOnce(join(dirname(this.repo), 'cache', 'snapshots', commit), (path) => {
      const index = `${path}.index`
      mkdirSync(path)
      this.git(['read-tree', commit], undefined, index)
      this.git([`--work-tree=${path}`, 'checkout-index', '--all'], undefined, index)
      for (const file of inventory(path)) chmodSync(join(path, file.path), 0o444)
    })
  }

  private paths(directory: string, files: WorkFile[]) {
    return `${files.map((file) => JSON.stringify(join(directory, file.path))).join('\n')}\n`
  }

  // Only the last inspected directory stays hot. Menu checks never write Git objects.
  private checked = new Map<string, { stamp: string; oid: string }>()
  async changed(artifact: Artifact, latest: FileEntry[]) {
    if (!existsSync(artifact.directory)) return false
    let files: WorkFile[]
    try {
      files = inventory(artifact.directory)
    } catch (error) {
      if (error instanceof Problem && error.code === 'EMPTY') return true
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return existsSync(artifact.directory)
      throw error
    }
    if (files.length !== latest.length) return true
    const delivered = new Map(latest.map((f) => [f.path, f]))
    if (files.some((f) => delivered.get(f.path)?.size !== f.size)) return true
    const key = (f: WorkFile) => join(artifact.directory, f.path)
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
        child.stdin!.on('error', reject).end(this.paths(artifact.directory, changed))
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

  deliver(artifact: Artifact, description?: string, file?: string) {
    const { id, directory } = artifact
    const [previous, previousTree, previousMessage] = this.git([
      'for-each-ref',
      '--format=%(objectname)%00%(tree)%00%(contents)',
      branch(id),
    ])
      .toString()
      .trim()
      .split('\0')
    const count = previous ? Number(this.git(['rev-list', '--first-parent', '--count', previous])) : 0
    const skipped: string[] = []
    const files = inventory(directory, skipped)
    if (file !== undefined)
      requireValue(
        files.some((f) => f.path === file),
        'FILE_NOT_FOUND',
        `Unknown entry file: ${file}`,
      )
    // Use one hash-object invocation. No checkout, user index, attributes or clean filters.
    const ids = this.git(['hash-object', '-w', '--no-filters', '--stdin-paths'], this.paths(directory, files))
      .toString()
      .trim()
      .split('\n')
    requireValue(
      ids.length === files.length && unchanged(files, inventory(directory)),
      'CONFLICT',
      'The working directory changed during delivery. Retry once the files are stable.',
    )

    const staging = mkdtempSync(join(this.repo, 'index-'))
    try {
      const index = join(staging, 'index')
      const records = files.map((file, i) => `100644 ${ids[i]}\t${file.path}\0`).join('')
      this.git(['update-index', '-z', '--index-info'], records, index)
      const tree = this.git(['write-tree'], undefined, index).toString().trim()
      if (previous && previousTree === tree)
        return { version: count, message: previousMessage, created: false, skipped }

      const message = description || (previous ? 'Update ' : 'Initial delivery of ') + artifact.name
      const parent = previous ? ['-p', previous] : []
      const commit = this.git(['commit-tree', tree, ...parent, '-F', '-'], `${message}\n`)
        .toString()
        .trim()
      // Empty expected value means the first delivery must create a previously absent branch.
      this.git(['update-ref', branch(id), commit, previous])
      return { version: count + 1, message, created: true, skipped }
    } finally {
      rmSync(staging, { recursive: true, force: true })
    }
  }
}
