import { elementSummary, type Location, type Position, type Revision } from '../../core/model.ts'
import { clock } from '../format.ts'

export type { Annotation as Note } from '../../core/model.ts'

export function sourceName({ title, target }: Pick<Location, 'title' | 'target'>) {
  return title ?? target?.split('/').at(-1)
}

export function pageName(view: Revision, target: string) {
  return sourceName({ target, title: view.views.find((entry) => entry.path === target)?.title })
}

export function quoteOf(p: Position) {
  return p.type === 'element' ? elementSummary(p).quote : 'quote' in p ? p.quote : undefined
}

const period = (start: number, end = start) => (end > start ? `${clock(start)}–${clock(end)}` : clock(start))
export function spotLabel(p: Position) {
  if (p.type === 'canvas_point') return p.node ? '画板' : '画布位置'
  if (p.type === 'canvas_region') return '画布选区'
  if (p.type === 'time') return period(p.start, p.end)
  if (p.type === 'element') return '页面元素'
  if (p.type === 'markdown_image') return `图片 · ${p.alt || p.image.split('/').at(-1)}`
  if (p.type === 'json') return '数据字段'
  if ('line' in p) {
    const cell = p.type === 'cell' ? p : p.type === 'markdown' ? p.cell : undefined
    if (cell) return cell.column_name || '单元格'
    return p.quote ? '选中文字' : '选中内容'
  }
  if (p.time !== undefined) return period(p.time, p.end_time)
  return p.type === 'region' ? '框选区域' : '图上位置'
}

export const labelOf = (positions: Position[]) =>
  positions.length > 1 ? `${positions.length} 处选区` : positions[0] && spotLabel(positions[0])

export const authorName = (author: string) => (author === 'web' ? '我' : author)

/** Page context reaches the agent with the note, so the reviewer sees it too. */
export function contextOf(positions: Position[]) {
  const found = positions.flatMap((p) => ('context' in p && p.context ? [p.context] : []))
  return found.length ? JSON.stringify(found.length === 1 ? found[0] : found) : ''
}
