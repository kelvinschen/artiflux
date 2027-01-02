import {
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { basename, dirname, join, relative, sep } from 'node:path'
import { Problem, requireValue } from '../core/model.ts'

export interface WorkFile {
  path: string
  size: number
  stamp: string
}

export function workName(dir: string, home: string) {
  return dirname(dir) === join(home, 'work') ? basename(dir) : undefined
}

export function directory(path: string, home: string) {
  let dir: string
  try {
    // The native call also returns the on-disk case, so one directory has one identity.
    dir = realpathSync.native(path)
  } catch {
    throw new Problem('NO_DIRECTORY', `Directory unavailable: ${path}`)
  }
  requireValue(statSync(dir).isDirectory() && basename(dir), 'NO_DIRECTORY', 'Choose an artifact directory.')
  const inside = (child: string, parent: string) => child === parent || child.startsWith(parent + sep)
  requireValue(
    workName(dir, home) || (!inside(dir, home) && !inside(home, dir)),
    'INVALID_DIRECTORY',
    'Choose a directory under work/<name> or outside the data store.',
  )
  return dir
}

/** Whether a file or directory of this name is delivered. */
export function included(name: string) {
  if (!name || name.startsWith('.') || name === 'node_modules') return false
  requireValue(!/[\\\p{Cc}]/u.test(name), 'INVALID_PATH', `Unsupported filename: ${name}`)
  return true
}

/** Validate one live asset without walking the entire draft on each request. */
export async function workingFile(root: string, path: string) {
  requireValue(path.split('/').every(included), 'FILE_NOT_FOUND', 'No such working file.')
  const file = join(root, path)
  try {
    const resolved = await realpath(file)
    if (file === resolved) {
      const info = await stat(file)
      if (info.isFile()) return { file, size: info.size }
    }
  } catch {
    /* A working file can disappear between requests. */
  }
  throw new Problem('FILE_NOT_FOUND', 'No such working file.')
}

/** One inclusion policy for the draft and every delivery. Names what it leaves out in `skipped`. */
export function inventory(root: string, skipped: string[] = []): WorkFile[] {
  const files: WorkFile[] = []
  function visit(dir: string) {
    for (const name of readdirSync(dir).sort()) {
      const file = join(dir, name)
      const path = relative(root, file).split(sep).join('/')
      const stat = included(name) ? lstatSync(file) : undefined
      if (stat?.isDirectory()) visit(file)
      else if (stat?.isFile())
        files.push({
          path,
          size: stat.size,
          stamp: [stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':'),
        })
      else skipped.push(path)
    }
  }
  visit(root)
  requireValue(files.length, 'EMPTY', 'There are no deliverable files in this directory.')
  return files
}

export function unchanged(before: WorkFile[], after: WorkFile[]) {
  return (
    before.length === after.length &&
    before.every((f, i) => f.path === after[i].path && f.stamp === after[i].stamp)
  )
}

/** Prepare privately. Concurrent creators can only open the first completed copy. */
export function createOnce(path: string, prepare: (pending: string) => void) {
  if (existsSync(path)) return path
  const parent = dirname(path)
  mkdirSync(parent, { recursive: true, mode: 0o700 })
  const temp = mkdtempSync(join(parent, '.write-'))
  try {
    const pending = join(temp, 'content')
    prepare(pending)
    try {
      // rename refuses to replace a populated repository. link gives files the same guarantee.
      if (statSync(pending).isDirectory()) renameSync(pending, path)
      else linkSync(pending, path)
    } catch (error) {
      if (!existsSync(path)) throw error
    }
    return path
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}
