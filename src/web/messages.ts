import type { Rect } from '../core/geometry.ts'
import type { Gesture } from './canvas/gestures.ts'

export type CanvasGesture = Gesture | { kind: 'mark' | 'escape' } | (Rect & { kind: 'box'; done: boolean })

type Messages<Kinds> = { [Type in keyof Kinds & string]: { type: `artiflux:${Type}` } & Kinds[Type] }[keyof Kinds &
  string]

/** From the sandboxed page to the review window. */
export interface PageMessages {
  gesture: { gesture: CanvasGesture }
  page: { url: string }
  link: { url: string }
  scroll: { top: number; left: number }
  blocked: { url: string }
  pick: {
    x: number
    y: number
    box: Rect
    selector: string
    quote?: string
    context?: Record<string, unknown>
    rect?: Rect
    viewport?: { width: number; height: number; scroll_x: number; scroll_y: number }
    png?: string
  }
  pin: { id: string }
  miss: object
  cancel: object
  storage: { key: string | null; value: string | null }
  result: { key: string }
  submit: { key: string; payload: unknown }
}
/** As received. The page can forge every field, so each stays unknown until it is checked. */
export type PageMessage = Messages<{
  [Type in keyof PageMessages]: { [Field in keyof PageMessages[Type]]?: unknown }
}>

export type HtmlAnchor =
  { type: 'element'; selector: string; quote: string } | { type: 'region'; selector: string; rect: Rect }

/** From the review window to the page. */
export interface HostMessages {
  storage: PageMessages['storage']
  scroll: { top: number; left: number }
  mode: { canvas?: 'overview' | 'focused'; enabled: boolean; keys: boolean; ink: string; radius: string }
  capture: { rect: Rect }
  focus: { spot: HtmlAnchor }
  pins: { pins: { id: string; spot: HtmlAnchor }[]; ink: string }
}
export type HostMessage = Messages<HostMessages>
