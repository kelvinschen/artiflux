import { z } from 'zod'
import { Problem, requireValue } from './model.ts'

// The workbench disallows the dynamic code probe Zod runs when creating object schemas.
if (typeof window !== 'undefined') z.config({ jitless: true })

const id = z.string().min(1)
const color = z
  .string()
  .regex(/^(?:[1-6]|#[\da-f]{6})$/i)
  .optional()
const path = z
  .string()
  .min(1)
  .transform((value) => value.replace(/^(\.\/)+/, ''))
const box = { id, color, x: z.int(), y: z.int(), width: z.int().positive(), height: z.int().positive() }
const node = z.discriminatedUnion('type', [
  z.object({ ...box, type: z.literal('text'), text: z.string() }),
  z.object({ ...box, type: z.literal('file'), file: path, subpath: z.string().startsWith('#').optional() }),
  z.object({ ...box, type: z.literal('group'), label: z.string().optional() }),
])
const canvas = z.object({ nodes: z.array(node).default([]) })
export type Canvas = z.infer<typeof canvas>
export type CanvasNode = Canvas['nodes'][number]

/** File paths start at the delivery root, even for a nested canvas. */
export function readCanvas(file: string, text: string, files: Pick<ReadonlySet<string>, 'has'>): Canvas {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Problem('INVALID_CANVAS', `${file} must contain valid JSON.`)
  }
  const result = canvas.safeParse(data)
  if (!result.success) {
    const issue = result.error.issues[0]
    throw new Problem('INVALID_CANVAS', `${file} ${issue.path.join('.')}: ${issue.message}`)
  }
  const nodes = new Set<string>()
  for (const n of result.data.nodes) {
    requireValue(!nodes.has(n.id), 'INVALID_CANVAS', `${file}: duplicate node id "${n.id}".`)
    nodes.add(n.id)
    if (n.type === 'file')
      requireValue(
        files.has(n.file),
        'INVALID_CANVAS',
        `${file}: node "${n.id}" refers to missing file "${n.file}".`,
      )
  }
  return result.data
}
