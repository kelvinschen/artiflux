import type { Position } from '../../core/model.ts'

const trim = (s: string) => s.trim().slice(0, 2048)
const blocks = '[data-block]'
export const selectable = '[data-block],img[data-image],[data-source],[data-pointer],tr[data-record] td'

function cellAddress(cell: HTMLTableCellElement) {
  const row = cell.parentElement as HTMLTableRowElement
  return {
    row: Number(row.dataset.record ?? row.rowIndex),
    column: cell.cellIndex,
    column_name: trim(cell.closest('table')?.rows[0]?.cells[cell.cellIndex]?.textContent ?? ''),
  }
}

// A native selection may include a trailing break or begin on a node boundary.
function edge(range: Range, last: boolean) {
  let node = last ? range.endContainer : range.startContainer
  let at = last ? range.endOffset : range.startOffset
  if (!(node instanceof Text) || (last ? at === 0 : at === node.length)) {
    const walker = document.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT, (n) =>
      range.intersectsNode(n) &&
      !(n === range.startContainer && n.textContent?.length === range.startOffset) &&
      !(n === range.endContainer && range.endOffset === 0) &&
      n.parentElement?.closest(blocks)
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_REJECT,
    )
    const found = last ? walker.lastChild() : walker.firstChild()
    if (!found) return
    node = found
    at = last ? (found as Text).length : 0
  }
  const block = node.parentElement?.closest<HTMLElement>(blocks)
  if (!block) return
  const prefix = new Range()
  prefix.selectNodeContents(block)
  prefix.setEnd(node, at)
  return { block, at: prefix.toString().length }
}

export function sourceSpan(start: HTMLElement, end: HTMLElement, commit = false) {
  const a = Number(start.dataset.source),
    b = Number(end.dataset.source)
  let quote = ''
  if (commit) {
    const range = new Range()
    range.setStartBefore(a < b ? start : end)
    range.setEndAfter(a < b ? end : start)
    quote = trim(range.toString())
  }
  return { type: 'source' as const, line: Math.min(a, b), end_line: Math.max(a, b), quote }
}

// Code keeps its line breaks, so a selection inside it has exact source lines.
function sourceLine(block: HTMLElement, at: number, last: boolean) {
  const from = Number(block.dataset.block),
    to = Number(block.dataset.end)
  if (block.localName !== 'pre') return last ? to : from
  const text = block.textContent
  const breaks = (s: string) => s.split('\n').length - 1
  const fence = to - from > breaks(text.replace(/\n$/, '')) ? 1 : 0
  return from + fence + breaks(last ? text.slice(0, at).replace(/\n$/, '') : text.slice(0, at))
}

export function pick(start: HTMLElement): Position | undefined {
  if (start.dataset.pointer !== undefined) {
    return { type: 'json', pointer: start.dataset.pointer, quote: start.dataset.value ?? trim(start.textContent) }
  }
  const row = start.closest<HTMLElement>('tr[data-record]')
  if (row && start instanceof HTMLTableCellElement) {
    return {
      type: 'cell',
      ...cellAddress(start),
      line: Number(row.dataset.line),
      end_line: Number(row.dataset.end),
      quote: trim(start.textContent),
    }
  }
  const sel = window.getSelection()
  const range = sel?.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0).cloneRange() : undefined
  const prose = start.closest('.prose')
  if (!prose || (!range && start === prose)) return
  if (!range && start instanceof HTMLImageElement) {
    return {
      type: 'markdown_image',
      line: Number(start.dataset.imageLine),
      end_line: Number(start.dataset.end),
      column: Number(start.dataset.column),
      image: start.dataset.image!,
      alt: trim(start.alt),
    }
  }
  const inside = range && prose.contains(range.commonAncestorContainer)
  if (range) {
    if (!range.intersectsNode(prose)) return
    if (!prose.contains(range.startContainer)) range.setStart(prose, 0)
    if (!prose.contains(range.endContainer)) range.setEnd(prose, prose.childNodes.length)
  }
  const first = range ? edge(range, false) : { block: start, at: 0 }
  const last = range ? edge(range, true) : { block: start, at: start.textContent.length }
  if (!first || !last) return
  const list = Array.from(prose.querySelectorAll<HTMLElement>(blocks))
  const a = list.indexOf(first.block),
    b = list.indexOf(last.block)
  if (a < 0 || b < 0) return
  return {
    type: 'markdown',
    line: sourceLine(first.block, first.at, false),
    end_line: sourceLine(last.block, last.at, true),
    block: a,
    start: first.at,
    end_block: b,
    end: last.at,
    quote: trim(range ? (inside ? sel!.toString() : range.toString()) : start.textContent),
    prefix: first.block.textContent.slice(Math.max(0, first.at - 32), first.at),
    suffix: last.block.textContent.slice(last.at, last.at + 32),
    cell: a === b && first.block instanceof HTMLTableCellElement ? cellAddress(first.block) : undefined,
  }
}

function textPoint(block: Element, index: number) {
  const nodes = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
  while (nodes.nextNode()) {
    const node = nodes.currentNode as Text
    if (node.length && index <= node.length) return { node, index }
    index -= node.length
  }
  return undefined
}

export function locateSpot(root: HTMLElement, p: Position) {
  if (p.type === 'markdown_image') {
    const node = root.querySelector<HTMLImageElement>(
      `img[data-image-line="${p.line}"][data-column="${p.column}"]`,
    )
    if (node?.dataset.image === p.image) return { node, rect: node.getBoundingClientRect() }
    return
  }
  if (p.type === 'markdown') {
    const list = root.querySelectorAll<HTMLElement>(blocks)
    const first = list[p.block],
      last = list[p.end_block]
    if (!first || !last) return
    const a = textPoint(first, p.start),
      b = textPoint(last, p.end)
    if (!a || !b) return { node: first, rect: first.getBoundingClientRect() }
    const range = new Range()
    range.setStart(a.node, a.index)
    range.setEnd(b.node, b.index)
    return { node: first, rect: range.getBoundingClientRect(), range }
  }
  if (p.type === 'source') {
    const lines = root.querySelector('.source-lines')?.children
    const hits = !lines
      ? Array.from(root.querySelectorAll<HTMLElement>('[data-block],[data-line]')).filter(
          ({ dataset }) => Number(dataset.block ?? dataset.line) <= p.end_line && Number(dataset.end) >= p.line,
        )
      : undefined
    const first = lines?.[p.line - 1] ?? hits?.[0],
      last = lines?.[p.end_line - 1] ?? hits?.at(-1)
    if (!first || !last) return
    const a = first.getBoundingClientRect(),
      b = last.getBoundingClientRect()
    return { node: first, rect: new DOMRect(a.x, a.y, a.width, b.bottom - a.top) }
  }
  const node =
    p.type === 'json'
      ? root.querySelector(`[data-pointer="${CSS.escape(p.pointer)}"]`)
      : p.type === 'cell'
        ? root.querySelector<HTMLTableRowElement>(`[data-record="${p.row}"]`)?.cells[p.column]
        : undefined
  if (node?.getClientRects().length) return { node, rect: node.getBoundingClientRect() }
  return undefined
}
