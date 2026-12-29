import { z } from 'zod'

const quote = z.string().max(2048)
const offset = z.int().nonnegative()
const line = z.int().positive()
const fraction = z.number().min(0).max(1)
const rect = z.object({ x: fraction, y: fraction, width: fraction, height: fraction })
const viewport = z.object({ width: line, height: line, scroll_x: z.number(), scroll_y: z.number() })
const context = z.record(z.string(), z.unknown()).optional()
const selector = z.string().min(1).max(2048)

const lines = { line, end_line: line, quote }
const cell = { row: offset, column: offset, column_name: quote }
const position = z.discriminatedUnion('type', [
  z.object({ type: z.literal('element'), selector, quote, context }),
  z.object({ type: z.literal('source'), ...lines }),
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
  z.object({ type: z.literal('point'), rect }),
  z.object({
    type: z.literal('region'),
    rect,
    quote: quote.optional(),
    selector: selector.optional(),
    viewport: viewport.optional(),
    context,
  }),
])

const request_id = z
  .string()
  .regex(/^[0-9a-f]{24}$/)
  .optional()
export const annotationInput = z.strictObject({
  ref: z.string(),
  target: z.string().optional(),
  message: z.string().optional(),
  action: z.enum(['resolve', 'reopen']).optional(),
  positions: z.array(position).max(48).optional(),
  request_id,
})
export const changeInput = z.object({ ref: z.string(), message: z.string().trim().min(1).nullable() })
export const reviewInput = z.strictObject({
  ref: z.string(),
  verdict: z.enum(['approved', 'changes_requested']),
  message: z.string().optional(),
  request_id,
})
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

export type Position = z.infer<typeof position>
export type AnnotationInput = z.infer<typeof annotationInput>
export type ReviewInput = z.infer<typeof reviewInput>
