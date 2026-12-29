import type { Position } from './inputs.ts'

export type { AnnotationInput, Position } from './inputs.ts'

export const webFileLimit = 32 * 1024 * 1024
export const lineFileLimit = 4 * 1024 * 1024

/** Values shared by the CLI, HTTP service and browser. Keep this module platform-free. */
export interface Artifact {
  id: string
  name: string
  directory: string
}

export interface Version {
  version: number
  commit: string
  message: string
  created_at: string
}

export interface FileEntry {
  path: string
  size: number
  oid: string
}

export interface Revision {
  ref: string
  name: string
  message: string
  entry: string
  files: FileEntry[]
  versions: Version[]
}

export type Action = 'reply' | 'resolve' | 'reopen'
type Status = 'open' | 'resolved'

export interface Reply {
  action: Action
  text?: string
}

export interface Location {
  target?: string
  positions: Position[]
  screenshot?: { width: number; height: number }
}

export interface Annotation extends Location {
  id: string
  ref: string
  note_ref: string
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

export interface PageResult {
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
