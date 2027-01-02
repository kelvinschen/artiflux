import { posix } from 'node:path'
import { z } from 'zod'
import { format, Problem, requireValue, type View } from './model.ts'

const manifest = 'artiflux.json'
const config = z.strictObject({
  views: z.array(z.strictObject({ title: z.string().trim().min(1), path: z.string().min(1) })).min(1),
})

/** Read the declaration from the same tree as its targets. No separate view registry. */
export function views<T extends { path: string }>(files: T[], title: string, read: (file: T) => string): View[] {
  const declaration = files.find((f) => f.path === manifest)
  const paths = new Set(files.map((f) => f.path))
  if (!declaration) {
    const entry = ['index.html', 'index.htm', 'index.md', 'README.md'].find((path) => paths.has(path))
    if (entry) return [{ title, path: entry }]
    const candidates = [...paths].filter((path) => {
      const kind = format(path)
      return kind === 'text' ? /\.(txt|text)$/i.test(path) || !posix.extname(path) : kind !== 'binary'
    })
    requireValue(
      candidates.length === 1,
      'VIEW_REQUIRED',
      `Choose an entry in ${manifest}. Candidates: ${candidates.join(', ') || 'none'}.`,
    )
    return [{ title, path: candidates[0] }]
  }

  const text = read(declaration)
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Problem('INVALID_VIEWS', `${manifest} must contain valid JSON.`)
  }
  const parsed = config.safeParse(data)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw new Problem('INVALID_VIEWS', `${manifest} ${issue.path.join('.')}: ${issue.message}`)
  }
  paths.delete(manifest)
  return parsed.data.views.map(({ title, path }, index) => {
    const target = posix.normalize(path)
    requireValue(
      paths.delete(target),
      'INVALID_VIEWS',
      `${manifest} views[${index}]: choose a unique file in this delivery. Check ${path}.`,
    )
    return { title, path: target }
  })
}
