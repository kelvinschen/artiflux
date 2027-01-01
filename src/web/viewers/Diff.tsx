import {
  type FileContents,
  type FileDiffMetadata,
  type PostRenderPhase,
  parseDiffFromFile,
  type ScrollRequestResult,
  type SelectionSide,
  VirtualizedFile,
  VirtualizedFileDiff,
} from '@pierre/diffs'
import { File, FileDiff, useVirtualizer, Virtualizer } from '@pierre/diffs/react'
import { useQuery } from '@tanstack/react-query'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { FileEntry, Revision } from '../../core/model.ts'
import type { Focus } from '../annotation/surface.ts'
import { original } from '../client.ts'
import { theme } from './highlight.ts'

type Renderer = VirtualizedFile<undefined, undefined> | VirtualizedFileDiff<undefined, undefined>

type Target = { line: number; end_line: number; jump: Focus }
type Props = { target?: Target; narrow: boolean; settle: (jump: Focus) => void }
// A range can cross a fold even when both endpoints are visible. Expansion is additive,
// so remember how far each edge has opened for the lifetime of this diff.
function sourceRangeRevealer(
  renderer: Pick<VirtualizedFileDiff, 'revealLine' | 'expandHunk'>,
  data: FileDiffMetadata,
) {
  const opened = new Map<number, { up: number; down: number }>()
  return (side: SelectionSide, start: number, end: number) => {
    if (start === end) {
      renderer.revealLine(start, side)
      return
    }
    for (const [index, hunk] of data.hunks.entries()) {
      const last = side === 'additions' ? hunk.additionLineIndex : hunk.deletionLineIndex
      const first = last - hunk.collapsedBefore + 1
      if (first > end) return
      if (last < start || hunk.collapsedBefore <= 1) continue
      const shown = opened.get(index) ?? { up: 0, down: 0 }
      const up = end - (first + shown.up) + 1
      const down = last - shown.down - start + 1
      const count = Math.min(up, down, hunk.collapsedBefore - shown.up - shown.down)
      if (count <= 0) continue
      const edge = up <= down ? 'up' : 'down'
      renderer.expandHunk(index, edge, count)
      shown[edge] += count
      opened.set(index, shown)
    }
    // Context after the last hunk can only open from the top.
    renderer.revealLine(end, side)
  }
}

function SourceLines({
  data,
  narrow,
  target,
  side,
  settle,
}: Pick<Props, 'narrow' | 'target' | 'settle'> & {
  data: FileContents | FileDiffMetadata
  side: SelectionSide
}) {
  const virtualizer = useVirtualizer()
  const [renderer, setRenderer] = useState<Renderer>()
  const reveal = useMemo(
    () =>
      renderer instanceof VirtualizedFileDiff && 'hunks' in data ? sourceRangeRevealer(renderer, data) : undefined,
    [renderer, data],
  )
  const { line: start, end_line: end } = target ?? {}
  const jump = target?.jump
  const [entry] = useState(jump)
  const [landed, setLanded] = useState(false)
  const options = useMemo(
    () => ({
      diffStyle: narrow ? ('unified' as const) : ('split' as const),
      themeType: 'light' as const,
      overflow: narrow || /\.(?:md|markdown)$/i.test(data.name) ? ('wrap' as const) : ('scroll' as const),
      hunkSeparators: 'metadata' as const,
      theme,
      diffIndicators: 'classic' as const,
      lineDiffType: 'word-alt' as const,
      disableFileHeader: true,
      unsafeCSS: `
      [data-column-number][data-selected-line] {
        color: color-mix(in srgb, var(--mark-rule) 48%, var(--ink));
        box-shadow: inset 2px 0 var(--mark-rule);
      }
      /* Unified rows alternate between versions. Keep the other revision's changes in their own color. */
      [data-diff-type="single"] [data-selected-line][data-line-type="change-${side === 'additions' ? 'deletion' : 'addition'}"] {
        --diffs-computed-selected-line-bg: var(--diffs-computed-diff-line-bg);
        &[data-column-number] { box-shadow: none; color: var(--diffs-diff-line-mix-target); }
      }
      [data-line], [data-column-number] {
        transition-property: background-color, color, box-shadow;
        transition-duration: var(--quick);
        transition-timing-function: var(--ease);
      }
    `,
      onPostRender(node: HTMLElement, instance: unknown, phase: PostRenderPhase) {
        // The initial mount can be a placeholder while the syntax theme loads.
        if (phase === 'unmount' || !node.shadowRoot?.querySelector('[data-line]')) return
        if (instance instanceof VirtualizedFileDiff || instance instanceof VirtualizedFile) setRenderer(instance)
      },
    }),
    [narrow, data.name, side],
  )

  useLayoutEffect(() => {
    const viewport = virtualizer?.getRoot()
    if (!virtualizer || !(viewport instanceof HTMLElement) || !renderer || !jump || !start || !end) return
    reveal?.(side, start, end)
    const animate = entry !== jump && !matchMedia('(prefers-reduced-motion: reduce)').matches
    let previous = performance.now() - 16
    const clear = () => settle(jump)
    let disposed = false
    let timer: number | undefined
    const onDone = (result: ScrollRequestResult) => {
      if (disposed) return
      if (result !== 'settled') return clear()
      setLanded(true)
      renderer.setSelectedLines({ start, end, side }, { activeLineSide: side })
      timer = window.setTimeout(clear, 1600)
    }
    // Expansion and line wrapping can change the measured row on each frame. A new file
    // enters at its destination. Within a file, ease only the last part of long jumps.
    virtualizer.scrollSpanIntoView({
      align: 'start',
      onDone,
      resolveSpan() {
        const row = renderer.getLinePosition(start, side)
        if (!row || renderer.top === undefined) return
        const { clientHeight, scrollHeight } = viewport
        const last = start !== end ? renderer.getLinePosition(end, side) : row
        const height = last ? last.top + last.height - row.top : row.height
        const inset = Math.max(24, (clientHeight - height) / 2)
        const top = Math.max(0, Math.min(renderer.top + row.top - inset, scrollHeight - clientHeight))
        if (!animate) return { top, height: row.height }
        const now = performance.now()
        const distance = top - virtualizer.getScrollTop()
        const remaining =
          Math.min(Math.abs(distance), clientHeight * 0.45) * Math.exp(-Math.max(8, now - previous) / 58)
        previous = now
        return { top: remaining < 5 ? top : top - Math.sign(distance) * remaining, height: row.height }
      },
    })
    return () => {
      disposed = true
      virtualizer.cancelScroll(onDone)
      window.clearTimeout(timer)
      renderer.setSelectedLines(null)
    }
  }, [virtualizer, renderer, reveal, start, end, side, jump, entry, settle])

  const positioning = !!entry && !!jump && !landed
  return (
    <>
      {positioning && <div role="status" aria-label="正在定位标注" />}
      <div className="diff-lines" data-positioning={positioning || undefined}>
        {'hunks' in data ? <FileDiff fileDiff={data} options={options} /> : <File file={data} options={options} />}
      </div>
    </>
  )
}

export default function Diff({
  left,
  right,
  file,
  focus,
}: {
  left: Revision
  right: Revision
  file: string
  focus?: Focus
}) {
  const root = useRef<HTMLDivElement>(null)
  const [narrow, setNarrow] = useState(innerWidth < 900)
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([e]) => setNarrow(e.contentRect.width < 730))
    observer.observe(root.current!)
    return () => observer.disconnect()
  }, [])
  const [settled, setSettled] = useState<Focus>()
  const settle = useCallback((jump: Focus) => setSettled(jump), [])
  const target = focus?.spot?.type === 'source' && focus !== settled ? { ...focus.spot, jump: focus } : undefined
  const side = focus?.note.ref === left.ref ? 'deletions' : 'additions'
  const beforeFile = left.files.find((f) => f.path === file)
  const afterFile = right.files.find((f) => f.path === file)
  const same = beforeFile && afterFile && beforeFile.oid === afterFile.oid
  const skip = same && focus?.spot?.type !== 'source'
  const { data, error } = useQuery({
    enabled: !skip,
    queryKey: ['diff', left.ref, right.ref, file],
    staleTime: Infinity,
    queryFn: async ({ client }) => {
      async function read(view: Revision, f?: FileEntry) {
        if (!f) return null
        if (f.size > 2_000_000) throw Error('文件较大，请分别查看两版源码')
        const contents = await client.fetchQuery(original(view, file, f.oid))
        if (contents.includes('\0')) throw Error('此文件无法按文本对比')
        return { name: file, contents }
      }
      if (same) return read(right, afterFile)
      const [before, after] = await Promise.all([read(left, beforeFile), read(right, afterFile)])
      return parseDiffFromFile(before, after)
    },
  })
  return (
    <div ref={root} className="diff">
      {skip ? (
        <p className="empty">两版源码一致</p>
      ) : error ? (
        <div role="alert" className="empty">
          {error.message}
        </div>
      ) : !data ? (
        <div className="empty waiting">正在比较…</div>
      ) : (
        <Virtualizer className="diff-scroller">
          <SourceLines data={data} narrow={narrow} target={target} settle={settle} side={side} />
        </Virtualizer>
      )}
    </div>
  )
}
