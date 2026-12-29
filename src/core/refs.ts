import { type FileEntry, requireValue } from './model.ts'

export interface Ref {
  id: string
  version?: number
  note?: string
  file?: string
}

const idPattern = '[a-z0-9]+'
const shortRef = new RegExp(`^(${idPattern})(?:@([1-9][0-9]*)(?:#(${idPattern}))?)?$`)

/** A copied local link is an address, never a URL to fetch. */
export function parseRef(value: string, origin: string): Ref {
  let file: string | undefined
  let raw = value
  if (value.startsWith('http:')) {
    const url = URL.parse(value)
    const path = url?.pathname.match(/^\/a\/([a-z0-9]+)(?:\/([1-9][0-9]*))?\/?$/)
    requireValue(
      url && url.origin === origin && !url.username && !url.password && path,
      'INVALID_REF',
      'Use a local Artiflux link, ID or ID@version.',
    )
    const note = url.searchParams.get('comment')
    file = url.searchParams.get('file') ?? undefined
    const version = url.searchParams.get('side') === 'base' ? url.searchParams.get('base') : path[2]
    raw = path[1] + (version ? `@${version}` : '') + (note == null ? '' : `#${note}`)
  }
  const match = shortRef.exec(raw)
  requireValue(
    match && (!match[2] || Number.isSafeInteger(Number(match[2]))),
    'INVALID_REF',
    'Expected ID, ID@version or ID@version#note.',
  )
  return { id: match[1], version: match[2] ? Number(match[2]) : undefined, note: match[3], file }
}

export function fixed(ref: Ref): string {
  requireValue(ref.version, 'VERSION_REQUIRED', `Use a fixed version. Run artiflux show ${ref.id} first.`)
  return `${ref.id}@${ref.version}`
}

export function link(origin: string, ref: Ref, base?: number): string {
  const url = new URL(`/a/${ref.id}${ref.version ? `/${ref.version}` : ''}`, origin)
  if (ref.file) url.searchParams.set('file', ref.file)
  if (ref.note) url.searchParams.set('comment', ref.note)
  if (base) url.searchParams.set('base', String(base))
  return url.href
}

/** Literal filenames have precedence, including names containing a colon. */
export function parseTarget(value: string, files: FileEntry[]) {
  const literal = files.find((f) => f.path === value)
  if (literal) return { file: literal }
  const match = value.match(/^(.+):([1-9]\d*)(?:-([1-9]\d*))?$/u)
  const file = match && files.find((f) => f.path === match[1])
  requireValue(match && file, 'FILE_NOT_FOUND', `Unknown file or range: ${value}`)
  const line = Number(match[2])
  const end_line = Number(match[3] ?? match[2])
  requireValue(
    Number.isSafeInteger(end_line) && line <= end_line,
    'INVALID_RANGE',
    'Use a 1-based inclusive range.',
  )
  return { file, range: { line, end_line } }
}
