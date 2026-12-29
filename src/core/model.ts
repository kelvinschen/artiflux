import type { Position, ReviewInput } from './inputs.ts'

export type { AnnotationInput, ImportInput, Position, ReviewInput } from './inputs.ts'

export const webFileLimit = 32 * 1024 * 1024
export const lineFileLimit = 4 * 1024 * 1024

/** Values shared by the CLI, HTTP service and browser. Keep this module platform-free. */
export interface Artifact {
  id: string
  name: string
  directory: string | null
  /** The server this Artifact was published to. Its feedback lives there, not in this store. */
  remote: string | null
}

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

export interface Revision {
  ref: string
  /** Where the browser loads this revision's files from. */
  content: string
  name: string
  message: string
  entry: string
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
  positions: Position[]
  screenshot?: { width: number; height: number }
}

export interface Annotation extends Location, Signed {
  id: string
  ref: string
  note_ref: string
  text: string
  status: Status
  replies: Reply[]
}

/** One reviewer's conclusion on one delivery. The next delivery needs its own. */
export interface Review extends Signed {
  id: string
  verdict: ReviewInput['verdict']
  message?: string
}

export interface Feedback {
  ref: string
  latest_ref: string
  review?: Review
  annotations: Annotation[]
  results?: PageResult[]
}

export interface PageResult extends Signed {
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

export function entry(files: readonly { path: string }[]): string {
  const common = ['index.html', 'index.htm', 'index.md', 'README.md']
  return common.find((name) => files.some((file) => file.path === name)) ?? files[0]?.path ?? ''
}
