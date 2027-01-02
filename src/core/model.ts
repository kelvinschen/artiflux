import type { Position } from './inputs.ts'

export type { AnnotationInput, BatchInput, ImportInput, Position } from './inputs.ts'

export const webFileLimit = 32 * 1024 * 1024
export const lineFileLimit = 4 * 1024 * 1024

/** Values shared by the CLI, HTTP service and browser. Keep this module platform-free. */
export interface Artifact {
  id: string
  name: string
  title: string | null
  directory: string | null
  /** The last commit this working directory successfully delivered. */
  base: string | null
  /** Set on the original machine for browser redirects, including a share under the same name. */
  local_name: string | null
  remote: string | null
  owner: string | null
  deleted: number | null
  incoming: string | null
  outgoing: string | null
}

export type Identity = Pick<Artifact, 'id' | 'name' | 'title'>

export function excerpt(text: string) {
  const chars = Array.from(text)
  return chars.length > 120 ? `${chars.slice(0, 119).join('')}…` : text
}

export function elementSummary(p: Extract<Position, { type: 'element' }>) {
  const selector = p.selector.split(' > ').at(-1)!
  // A tag name used to match an unlabelled shape adds nothing to its excerpt.
  const quote = selector.startsWith(`${p.quote}:nth-child(`) ? '' : p.quote
  return { selector, quote }
}

/** Keep the page's explicit context and selector alongside the short excerpt. */
export function positionSummary(p: Position, fullQuote = false) {
  if (p.type === 'time' || p.type === 'point' || p.type === 'canvas_point' || p.type === 'canvas_region') return p
  if (p.type === 'markdown_image') return { ...p, alt: fullQuote ? p.alt : excerpt(p.alt) }
  const origin = p.node ? { node: p.node } : {}
  if (p.type === 'region') {
    const { type, rect, time, end_time, context } = p
    return { ...origin, type, rect, time, end_time, context }
  }
  const quote = fullQuote ? p.quote : excerpt(p.quote)
  if (p.type === 'element') return { ...p, quote }
  if (p.type === 'json') return { ...origin, type: p.type, pointer: p.pointer, quote }
  const cell = p.type === 'cell' ? p : p.type === 'markdown' ? p.cell : undefined
  const column_name = cell && (cell.column_name || `C${cell.column + 1}`)
  return { ...origin, type: p.type, line: p.line, end_line: p.end_line, column_name, quote }
}

export type WatchInput = { ref: string; author: string } & (
  | {
      type: 'note'
      notes: (Pick<Annotation, 'note_ref' | 'target' | 'title' | 'text' | 'screenshot' | 'screenshot_file'> & {
        positions: ReturnType<typeof positionSummary>[]
      })[]
    }
  | { type: 'reply'; note_ref: string; text: string; status: Status }
  | { type: 'result'; target: string; key: string; payload: unknown }
)

export const namePattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const protocol = 2

export interface Version {
  version: number
  commit: string
  message: string
  author: string
  created_at: string
}

export interface FileEntry {
  path: string
  size: number
  oid: string
}

export interface View {
  title: string
  path: string
}

export interface Revision {
  ref: string
  id: string
  /** Where the browser loads this revision's files from. */
  content: string
  name: string
  message: string
  views: View[]
  files: FileEntry[]
  versions: Version[]
}

export type Action = 'reply' | 'resolve' | 'reopen'
type Status = 'open' | 'resolved'

/** A person's or agent's name. A slash is added only by a server, so nobody can write one themselves. */
export const labelPattern = /^[\p{L}\p{N}](?:[\p{L}\p{N} ._@()+-]{0,62}[\p{L}\p{N})+])?$/u

/** How a server signs for the holder of a token: 'kyran' in the review window, 'kyran/codex' from a CLI. */
export const signed = (name: string, label: string) => (label === 'web' ? name : `${name}/${label}`)

/** Without a server: 'web' for the review window, a self-declared name for a CLI caller. */
interface Signed {
  author: string
  created_at: string
}

export interface Reply extends Signed {
  action: Action
  text?: string
}

export interface Location {
  target?: string
  title?: string
  positions: Position[]
  screenshot?: { width: number; height: number }
}

export interface Annotation extends Location, Signed {
  id: string
  ref: string
  note_ref: string
  /** Local to the CLI reading this feedback. */
  screenshot_file?: string
  text: string
  status: Status
  replies: Reply[]
}

export interface Feedback {
  ref: string
  latest_ref: string
  annotations: Annotation[]
  results?: PageResult[]
}

export interface PageResult extends Signed {
  ref: string
  id: string
  target: string
  key: string
  payload: unknown
}

export class Problem extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

export function requireValue(value: unknown, code: string, message: string): asserts value {
  if (!value) throw new Problem(code, message)
}

export function format(file: string) {
  if (/\.canvas$/i.test(file)) return 'canvas'
  if (/\.html?$/i.test(file)) return 'html'
  if (/\.(md|markdown)$/i.test(file)) return 'markdown'
  if (/\.(png|webp|jpe?g|avif|gif|svg|ico|bmp)$/i.test(file)) return 'image'
  if (/\.(json|csv|tsv)$/i.test(file)) return 'data'
  if (/\.(mp4|webm|mov)$/i.test(file)) return 'video'
  if (/\.(mp3|wav|m4a|ogg|flac|aac)$/i.test(file)) return 'audio'
  if (/\.(pdf|zip|tar|gz|xls[x]?|doc[x]?|ppt[x]?|woff2?|otf|ttf|wasm|bin|7z|rar)$/i.test(file)) return 'binary'
  return 'text'
}
