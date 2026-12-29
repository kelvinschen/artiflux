import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { TestContext } from 'node:test'
import { Library } from '../src/app/library.ts'

export function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'artiflux-test-'))
  const home = join(root, 'data')
  const dir = join(root, 'night-review')
  const lib = new Library({ home, origin: 'http://127.0.0.1:4317' })
  function put(path: string, value: string | Buffer) {
    const file = join(dir, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, value)
    return file
  }
  t.after(() => {
    lib.close()
    rmSync(root, { force: true, recursive: true })
  })
  return { lib, root, home, dir, put }
}
