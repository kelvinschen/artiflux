import { copyFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { feedback } from '../src/app/annotations.ts'
import { Library } from '../src/app/library.ts'
import { start } from '../src/server/server.ts'

// Keep the design review separate from the user's personal library.
const root = resolve(import.meta.dirname, '..')
const doc = join(root, 'docs/architecture')
process.env.ARTIFLUX_HOME = process.env.ARTIFLUX_REVIEW_HOME || join(root, '.artiflux/review')
process.env.ARTIFLUX_PORT = process.env.ARTIFLUX_REVIEW_PORT || '4318'
if (process.env.ARTIFLUX_REVIEW_HOST) process.env.ARTIFLUX_HOST = process.env.ARTIFLUX_REVIEW_HOST
const lib = new Library()
const current = lib.list(doc).artifacts.find((item) => item.working_directory === doc)

async function runningHere() {
  if (!current) return false
  try {
    const res = await fetch(`${lib.origin}/api/list`, { signal: AbortSignal.timeout(1200), redirect: 'error' })
    const data = await res.json()
    return data.artifacts.some((item) => item.id === current.id && item.working_directory === doc)
  } catch {
    return false
  }
}

let stop
try {
  if (process.argv[2] === 'notes') {
    if (!current) throw Error('请先运行 pnpm review 交付架构稿。')
    console.log(JSON.stringify(feedback(lib, current.id), null, 2))
  } else {
    try {
      stop = await start(lib, join(root, 'dist/web'))
    } catch (err) {
      if (err.code !== 'EADDRINUSE' || !(await runningHere())) throw err
    }
    mkdirSync(doc, { recursive: true })
    copyFileSync(join(root, 'ARCHITECTURE.md'), join(doc, 'ARCHITECTURE.md'))
    const receipt = lib.deliver(doc, 'Artiflux 架构设计 · Markdown')
    console.log(`架构评审  ${receipt.url}`)
    console.log(`交付引用  ${receipt.ref}`)
    console.log('读取标注  pnpm review:notes')
  }
} catch (err) {
  stop?.()
  console.error(err.code === 'EADDRINUSE' ? `${lib.origin} 已被占用，请设置 ARTIFLUX_REVIEW_PORT。` : err.message)
  process.exitCode = 1
} finally {
  if (!stop) lib.close()
}
