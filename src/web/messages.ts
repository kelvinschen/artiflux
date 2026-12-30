import type { Position } from '../core/model.ts'

type Rect = { x: number; y: number; width: number; height: number }
type Messages<Kinds> = { [Type in keyof Kinds & string]: { type: `artiflux:${Type}` } & Kinds[Type] }[keyof Kinds &
  string]

/** From the sandboxed page to the review window. */
export interface PageMessages {
  page: { url: string }
  blocked: { url: string }
  pick: {
    x: number
    y: number
    box: Rect
    selector: string
    quote: string
    context?: Record<string, unknown>
    rect?: Rect
    viewport?: { width: number; height: number; scroll_x: number; scroll_y: number }
    png?: string
  }
  pin: { id: string }
  miss: object
  cancel: object
  submit: { key: string; payload: unknown }
}
/** As received. The page can forge every field, so each stays unknown until it is checked. */
export type PageMessage = Messages<{
  [Type in keyof PageMessages]: { [Field in keyof PageMessages[Type]]?: unknown }
}>

/** From the review window to the page. */
export interface HostMessages {
  mode: { enabled: boolean; keys: boolean; ink: string }
  focus: { spot: Position }
  pins: { pins: { id: string; spot?: Position; number: number }[]; ink: string }
  answer: { saved: boolean }
}
export type HostMessage = Messages<HostMessages>
