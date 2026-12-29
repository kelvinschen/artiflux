import { type ChildProcessByStdio, spawn } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import { type FileEntry, requireValue } from '../core/model.ts'
import type { History } from './git.ts'

/** One ordered binary stream per local server. Requests never supply a Git expression. */
export class BlobReader {
  private readonly env: NodeJS.ProcessEnv
  private child?: ChildProcessByStdio<Writable, Readable, null>
  private chunks?: AsyncIterator<Buffer>
  private tail = Promise.resolve()

  constructor(history: History) {
    this.env = history.env
  }

  read(file: FileEntry) {
    const job = this.tail.then(() => this.next(file))
    this.tail = job.then(
      () => {},
      () => this.close(),
    )
    return job
  }

  private async next(file: FileEntry) {
    if (!this.child) {
      this.child = spawn('git', ['cat-file', '--batch'], { env: this.env, stdio: ['pipe', 'pipe', 'ignore'] })
      const out = this.child.stdout
      this.child.on('error', (err) => out.destroy(err))
      this.child.stdin.on('error', (err) => out.destroy(err))
      this.chunks = out[Symbol.asyncIterator]()
    }
    const header = Buffer.from(`${file.oid} blob ${file.size}\n`)
    const bytes = Buffer.allocUnsafe(header.length + file.size + 1)
    this.child.stdin.write(`${file.oid}\n`)
    let position = 0
    while (position < bytes.length) {
      const part = await this.chunks!.next()
      requireValue(!part.done && part.value.length <= bytes.length - position, 'GIT_ERROR', 'Incomplete Git blob.')
      position += part.value.copy(bytes, position)
      // Git can reply with a short "missing" header. Never wait for a body in that case.
      const prefix = Math.min(header.length, position)
      requireValue(
        bytes.subarray(0, prefix).equals(header.subarray(0, prefix)),
        'GIT_ERROR',
        'Unexpected Git blob header.',
      )
    }
    requireValue(bytes.at(-1) === 10, 'GIT_ERROR', 'Missing Git blob delimiter.')
    return bytes.subarray(header.length, -1)
  }

  close() {
    this.child?.stdin.end()
    this.child?.kill()
    this.child = undefined
  }
}
