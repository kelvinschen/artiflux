import { fromMarkdown } from 'mdast-util-from-markdown'
import { visit } from 'unist-util-visit'
import { type FileEntry, format, type Location, type Position } from '../core/model.ts'
import { contentUrl, localFile } from '../core/refs.ts'
import type { History } from '../storage/git.ts'

/** A whole paragraph or source range can identify an image without a pointer hit. */
function imageBlocks(file: string, text: string) {
  const root = fromMarkdown(text)
  const definitions = new Map<string, string>()
  visit(root, 'definition', ({ identifier, url }) => {
    if (!definitions.has(identifier)) definitions.set(identifier, url)
  })
  const content = '/content/'
  const base = new URL(contentUrl({ content }, file), 'https://artiflux.invalid')
  const images = new Map<number, Extract<Position, { type: 'markdown_image' }>>()
  visit(root, 'paragraph', ({ children }) => {
    if (children.length !== 1) return
    const [only] = children
    const img =
      (only.type === 'link' || only.type === 'linkReference') && only.children.length === 1
        ? only.children[0]
        : only
    if ((img.type !== 'image' && img.type !== 'imageReference') || !img.position) return
    const href = img.type === 'image' ? img.url : definitions.get(img.identifier)
    const image = href && localFile(content, href, base)?.path
    if (!image) return
    const { start, end } = img.position
    images.set(start.line, {
      type: 'markdown_image',
      line: start.line,
      end_line: end.line,
      column: start.column,
      image,
      alt: (img.alt ?? '').trim().slice(0, 2048),
    })
  })
  return images
}

/** Explicit picks already identify the image. Whole blocks need the document from the same revision. */
export function resolveImages(history: History, locations: Location[], manifest: () => FileEntry[]) {
  let files: Map<string, FileEntry> | undefined
  const documents = new Map<string, ReturnType<typeof imageBlocks>>()
  for (const { target, positions } of locations) {
    for (const [index, p] of positions.entries()) {
      const block = p.type === 'markdown' && !p.quote && !p.cell && p.block === p.end_block
      const source = p.type === 'source' && p.quote.includes('![')
      if (!block && !source) continue
      const path = p.node?.page?.path ?? p.node?.file ?? target
      if (!path || format(path) !== 'markdown') continue
      files ??= new Map(manifest().map((f) => [f.path, f]))
      if (!documents.has(path)) {
        const text = history.blob(files.get(path)!.oid).toString('utf8')
        documents.set(path, imageBlocks(path, text))
      }
      const image = documents.get(path)!.get(p.line)
      if (image?.end_line === p.end_line && files.has(image.image))
        positions[index] = p.node ? { ...image, node: p.node } : image
    }
  }
}
