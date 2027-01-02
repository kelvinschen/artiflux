import { type FileEntry, type Revision, requireValue } from './model.ts'

export interface Ref {
  id: string
  version?: number
  note?: string
  file?: string
  /** Set when the reference was a full link. */
  origin?: string
}

const pattern = /^([a-z0-9]+(?:-[a-z0-9]+)*|af_[a-f0-9]{24})(?:\/(?:v([1-9]\d*)|note@([1-9]\d*)))?$/

/** A short reference uses a name or a stable ID. A copied link additionally identifies its site. */
export function parseRef(value: string, expected?: string): Ref {
  const url = URL.parse(value)
  if (url) {
    requireValue(
      /^https?:$/.test(url.protocol) &&
        (!expected || url.origin === expected) &&
        !url.username &&
        !url.password &&
        url.pathname.startsWith('/a/'),
      'INVALID_REF',
      'Use an Artiflux link on the right site.',
    )
  }
  const match = pattern.exec(url ? url.pathname.slice(3).replace(/\/$/, '') : value)
  requireValue(
    match && Number.isSafeInteger(Number(match[2] ?? match[3] ?? 0)),
    'INVALID_REF',
    'Expected NAME, NAME/v3 or NAME/note@5.',
  )
  return {
    id: match[1],
    version: match[2] ? Number(match[2]) : undefined,
    note: match[3],
    file: url?.searchParams.get('file') ?? url?.searchParams.get('view') ?? undefined,
    origin: url?.origin,
  }
}

export const shortRef = ({ id, version, note }: Ref) =>
  note ? `${id}/note@${note}` : version ? `${id}/v${version}` : id

export function fixed({ id, version }: Ref): string {
  requireValue(version, 'VERSION_REQUIRED', `Use a fixed version. Run artiflux show ${id} first.`)
  return shortRef({ id, version })
}

export function link(origin: string, ref: Ref): string {
  const url = new URL(`/a/${shortRef(ref)}`, origin)
  if (ref.file) url.searchParams.set('file', ref.file)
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

export const contentUrl = ({ content }: Pick<Revision, 'content'>, file: string) =>
  content + file.split('/').map(encodeURIComponent).join('/')

export function localFile(content: string, href: string, base: URL) {
  const url = URL.parse(href, base)
  if (url?.origin !== base.origin || !url.pathname.startsWith(content)) return
  try {
    return {
      url,
      path: decodeURIComponent(url.pathname.slice(content.length)),
      hash: decodeURIComponent(url.hash.slice(1)),
      search: url.search,
    }
  } catch {
    return
  }
}
