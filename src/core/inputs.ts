import { z } from 'zod'
import { labelPattern, Problem } from './model.ts'

export function validate(result: { success: boolean }) {
  if (!result.success) throw new Problem('INVALID_REQUEST', 'Check the fields in the request.')
}

const quote = z.string().max(2048)
const offset = z.int().nonnegative()
const line = z.int().positive()
const fraction = z.number().min(0).max(1)
const seconds = z.number().nonnegative()
const rect = z.object({ x: fraction, y: fraction, width: fraction, height: fraction })
const viewport = z.object({ width: line, height: line, scroll_x: z.number(), scroll_y: z.number() })
const context = z.record(z.string(), z.unknown()).optional()
const selector = z.string().min(1).max(2048)

const lines = { line, end_line: line, quote }
/** In a video: the frame, and the end when the remark covers what follows. */
const frame = { time: seconds.optional(), end_time: seconds.optional() }
const cell = { row: offset, column: offset, column_name: quote }
const nodeRef = z.object({
  id: z.string().min(1),
  page: z
    .object({ path: z.string().min(1), hash: z.string().optional(), search: z.string().optional() })
    .optional(),
  file: z.string().optional(),
  subpath: z.string().optional(),
  width: line.optional(),
  height: line.optional(),
})
export type NodeRef = z.infer<typeof nodeRef>

const position = z
  .discriminatedUnion('type', [
    z.object({ type: z.literal('canvas_point'), x: z.number(), y: z.number() }),
    z.object({
      type: z.literal('canvas_region'),
      rect: z.object({
        x: z.number(),
        y: z.number(),
        width: z.number().positive(),
        height: z.number().positive(),
      }),
      nodes: z.array(nodeRef).optional(),
    }),
    z.object({ type: z.literal('element'), selector, quote, context }),
    z.object({ type: z.literal('source'), ...lines }),
    z.object({
      type: z.literal('markdown_image'),
      line,
      end_line: line,
      column: line,
      image: z.string().min(1),
      alt: quote,
    }),
    z.object({
      type: z.literal('markdown'),
      ...lines,
      block: offset,
      start: offset,
      end_block: offset,
      end: offset,
      prefix: z.string().max(32),
      suffix: z.string().max(32),
      cell: z.object(cell).optional(),
    }),
    z.object({ type: z.literal('cell'), ...lines, ...cell }),
    z.object({ type: z.literal('json'), pointer: z.string(), quote }),
    z.object({ type: z.literal('time'), start: seconds, end: seconds }),
    z.object({ type: z.literal('point'), rect, ...frame }),
    z.object({
      type: z.literal('region'),
      rect,
      ...frame,
      selector: selector.optional(),
      viewport: viewport.optional(),
      context,
    }),
  ])
  .and(z.object({ node: nodeRef.optional() }))

const request_id = z
  .string()
  .regex(/^[0-9a-f]{24}$/)
  .optional()
export const annotationInput = z.strictObject({
  ref: z.string(),
  target: z.string().optional(),
  message: z.string().optional(),
  action: z.enum(['resolve', 'reopen']).optional(),
  request_id,
})
export const batchInput = z.strictObject({
  ref: z.string(),
  request_id: request_id.unwrap(),
  notes: z
    .array(
      z.strictObject({
        target: z.string(),
        positions: z.array(position).max(48).optional(),
        message: z.string().trim().min(1),
        png: z
          .string()
          .regex(/^data:image\/png;base64,/)
          .optional(),
      }),
    )
    .min(1),
})
export type BatchInput = z.infer<typeof batchInput>
export const changeInput = z.object({ ref: z.string(), message: z.string().trim().min(1).nullable() })
export const resultInput = z.object({
  ref: z.string(),
  target: z.string(),
  key: z
    .string()
    .max(128)
    .regex(/^(?=.*\S)\P{Cc}+$/u),
  payload: z.unknown().nonoptional(),
  request_id,
})

const signature = { author: z.string().regex(labelPattern), created_at: z.iso.datetime() }
const id = z.string().regex(/^[0-9a-f]{24}$/)
/** Feedback that moves to a server together with its Artifact. */
export const importInput = z.strictObject({
  ref: z.string(),
  notes: z.array(
    z
      .strictObject({
        id: z.string().regex(/^[1-9]\d*$/),
        target: z.string().optional(),
        title: z.string().optional(),
        positions: z.array(position).max(48),
        screenshot: z.object({ width: line, height: line }).optional(),
        png: z.base64().optional(),
        text: z.string(),
        status: z.enum(['open', 'resolved']),
        replies: z.array(
          z.strictObject({
            action: z.enum(['reply', 'resolve', 'reopen']),
            text: z.string().optional(),
            request_id,
            ...signature,
          }),
        ),
        ...signature,
      })
      .refine((note) => !note.screenshot === !note.png),
  ),
  results: z.array(resultInput.pick({ target: true, key: true, payload: true }).extend({ id, ...signature })),
})

export type Position = z.infer<typeof position>
export type AnnotationInput = z.infer<typeof annotationInput>
export type ImportInput = z.infer<typeof importInput>
