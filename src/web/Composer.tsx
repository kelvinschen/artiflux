import { CornerDownLeft } from 'lucide-react'
import { useReducedMotion } from 'motion/react'
import * as m from 'motion/react-m'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { requestId, useReviewWrite, writeAnnotation, writeResult } from './client.ts'
import { contextOf, type Editor, type Pick, spotLabel } from './review.ts'
import { Button, Dialog, expand } from './ui/index.tsx'

const collapsed = { height: 0, marginBottom: 0, opacity: 0 }
const collapseTransition = {
  ...expand,
  duration: 0.18,
  opacity: { delay: 0.055, duration: 0.125, ease: expand.ease },
}

interface Props {
  editor: Editor
  reference: string
  file: string
  inline?: boolean
  closing?: boolean
  onCancel: () => void
  onFinish: (receipt?: DOMRect) => void
}

function placeEditor(node: HTMLElement, h: number, pick: Pick) {
  const viewport = window.visualViewport
  const x0 = (viewport?.offsetLeft ?? 0) + 10,
    y0 = (viewport?.offsetTop ?? 0) + 10
  const right = x0 + (viewport?.width ?? innerWidth) - 20
  let bottom = y0 + (viewport?.height ?? innerHeight) - 20
  const w = node.offsetWidth
  const { x, y, box = new DOMRect(x, y, 0, 0) } = pick
  // The handle that extends a video note is on the timeline.
  if ('time' in (pick.positions[0] ?? {}))
    bottom = Math.min(bottom, document.querySelector('.timeline')!.getBoundingClientRect().top - 6)
  const above = box.top - h - 10,
    below = box.bottom + 10
  const backward = box.height > 32 && y < box.top + box.height / 2
  let left = x - w / 2,
    top = below
  if (backward && above >= y0) top = above
  else if (below + h > bottom) {
    if (above >= y0) top = above
    else if (box.right + w + 10 <= right) {
      left = box.right + 10
      top = y - 32
    } else if (box.left - w - 10 >= x0) {
      left = box.left - w - 10
      top = y - 32
    } else {
      // If neither edge has a full editor's height, overlap as little of the selection as possible.
      const roomAbove = box.top - y0,
        roomBelow = bottom - box.bottom
      top =
        roomAbove <= 0 && roomBelow <= 0
          ? y + h + 14 <= bottom
            ? y + 14
            : y - h - 14
          : roomAbove > roomBelow
            ? above
            : below
    }
  }
  left = Math.max(x0, Math.min(left, right - w))
  top = Math.max(y0, Math.min(top, bottom - h))
  node.style.left = `${left}px`
  node.style.top = `${top}px`
}

export function Composer({ editor, reference, file, inline, closing, onCancel, onFinish }: Props) {
  const [text, setText] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()
  const result = editor.kind === 'result'
  const aspectRatio =
    !result && editor.png && editor.box?.height ? editor.box.width / editor.box.height : undefined
  const save = useReviewWrite(
    async ({ request_id, message, editor }: { request_id: string; message: string; editor: Editor }) => {
      const input = { ref: reference, target: file, request_id }
      if (editor.kind === 'result') await writeResult({ ...input, key: editor.key, payload: editor.payload })
      else await writeAnnotation({ ...input, message, positions: editor.positions }, editor.png)
    },
  )
  function cancel() {
    save.cancel()
    if (result || reduced) onFinish()
    else onCancel()
  }
  // The page chose when this dialog appears. Its button must not catch a click meant for the page.
  const [armed, arm] = useState(!result)
  useEffect(() => {
    const timer = setTimeout(() => arm(true), 600)
    return () => clearTimeout(timer)
  }, [])
  const frame = result ? undefined : editor.positions[0]
  const context = result ? '' : contextOf(editor.positions)
  const disabled = closing || save.isPending || !armed || (!result && !text.trim())
  const multi = !result && ['markdown', 'cell', 'source', 'json'].includes(editor.positions[0]?.type)
  const dismiss = useEffectEvent((e: KeyboardEvent | PointerEvent) => {
    if (e instanceof KeyboardEvent) {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return
      e.preventDefault()
    } else {
      if (!(e.target instanceof Element) || form.current?.contains(e.target)) return
      if (e.target.closest('.time-handle') && !save.locked) return
      const extend = e.shiftKey && multi && e.target.closest('.reader')
      if (extend && !save.locked) return
      e.stopPropagation()
      e.preventDefault()
      // Cancelling pointerdown alone would let its click pick the next element.
      function consume(click: MouseEvent) {
        click.stopPropagation()
        click.preventDefault()
      }
      document.addEventListener('click', consume, { capture: true, once: true })
      document.addEventListener('pointerdown', () => document.removeEventListener('click', consume, true), {
        capture: true,
        once: true,
      })
      if (extend) return
      // Reading elsewhere must not cost the reviewer a written opinion.
      if (text.trim()) return field.current?.focus()
    }
    if (!save.isPending) cancel()
  })
  useEffect(() => {
    if (result || closing) return
    window.addEventListener('keydown', dismiss)
    document.addEventListener('pointerdown', dismiss, true)
    return () => {
      window.removeEventListener('keydown', dismiss)
      document.removeEventListener('pointerdown', dismiss, true)
    }
  }, [result, closing])
  // A fresh selection can interrupt the previous editor's exit.
  useLayoutEffect(() => {
    if (closing) return
    form.current?.removeAttribute('data-extending')
    setText('')
  }, [closing])
  useLayoutEffect(() => {
    const node = form.current
    const content = body.current
    if (!node || !content || result || closing) return
    if (inline) content.scrollIntoView({ block: 'nearest' })
    if (!document.activeElement?.matches('.time-handle')) field.current?.focus({ preventScroll: true })
    if (inline) return
    // Anchor to the final content height while only the frame unfolds.
    const place = () => placeEditor(node, content.offsetHeight, editor)
    place()
    const observer = new ResizeObserver(place)
    observer.observe(content)
    const controller = new AbortController()
    const { signal } = controller
    window.addEventListener('resize', place, { signal })
    visualViewport?.addEventListener('resize', place, { signal })
    if (multi) {
      // Shift temporarily uncovers the next position below a floating composer.
      const extend = (e: KeyboardEvent | PointerEvent) => {
        node.toggleAttribute(
          'data-extending',
          !field.current?.readOnly && e.shiftKey && (!(e instanceof KeyboardEvent) || e.key === 'Shift'),
        )
      }
      window.addEventListener('keydown', extend, { signal })
      window.addEventListener('keyup', extend, { signal })
      window.addEventListener('pointermove', extend, { signal })
      window.addEventListener('blur', () => node.removeAttribute('data-extending'), { signal })
    }
    return () => {
      observer.disconnect()
      controller.abort()
    }
  }, [inline, editor, result, multi, closing])
  const content = (
    <m.form
      ref={form}
      inert={closing}
      aria-label={result ? '页面结果' : '添加标注'}
      className={`composer ${result ? '' : inline ? 'inline-editor' : 'floating-editor'}`}
      initial={result || reduced ? false : { ...collapsed, opacity: 0.45 }}
      animate={closing ? collapsed : { height: 'auto', marginBottom: inline ? 12 : 0, opacity: 1 }}
      transition={closing ? collapseTransition : expand}
      onAnimationComplete={closing ? () => onFinish() : undefined}
      onSubmit={(e) => {
        e.preventDefault()
        if (disabled) return
        save.mutate(save.retry ?? { request_id: requestId(), message: text.trim(), editor }, {
          onSuccess: () => {
            if (result) editor.answer(true)
            onFinish(form.current?.getBoundingClientRect())
          },
        })
      }}
    >
      <div ref={body} className="composer-content">
        {result ? (
          <>
            <strong>确认提交页面结果</strong>
            <p>
              {file} · {editor.key}
            </p>
            <pre>{JSON.stringify(editor.payload, null, 2)}</pre>
          </>
        ) : (
          <>
            <div className="between">
              <code className="truncate">
                {editor.positions.length > 1
                  ? `${editor.positions.length} 处选区`
                  : editor.positions[0]
                    ? spotLabel(editor.positions[0])
                    : file}
              </code>
            </div>
            {frame && 'time' in frame && !frame.end_time && <small>拖动进度条上的把手，可标到之后的某一刻</small>}
            {editor.png && (
              <img
                className="crop"
                src={editor.png}
                alt="框选截图"
                width={editor.box?.width || undefined}
                style={
                  aspectRatio
                    ? { aspectRatio, maxWidth: `min(100%, var(--crop-height) * ${aspectRatio})` }
                    : undefined
                }
              />
            )}
            {editor.positions.map((p, i) => 'quote' in p && p.quote && <blockquote key={i}>{p.quote}</blockquote>)}
            {context && (
              <code className="context truncate" title={context}>
                {context}
              </code>
            )}
            {!editor.png && editor.positions[0]?.type === 'region' && <small>未能生成截图，将保留选区位置</small>}
            <textarea
              ref={field}
              value={text}
              aria-label="标注意见"
              placeholder="写下想法或疑问…"
              rows={3}
              readOnly={save.locked}
              onChange={(e) => {
                setText(e.target.value)
                if (save.isError) save.reset()
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  e.currentTarget.form?.requestSubmit()
                }
              }}
            />
          </>
        )}
        {save.warning && <p role="alert">{save.warning}</p>}
        <div className="actions">
          {result ? (
            <Dialog.Close disabled={save.isPending}>取消</Dialog.Close>
          ) : (
            <Button disabled={save.isPending} onClick={cancel}>
              取消
            </Button>
          )}
          <Button type="submit" className="primary" disabled={disabled}>
            {save.retry ? (
              result ? (
                '重试提交'
              ) : (
                '重试'
              )
            ) : result ? (
              '确认提交'
            ) : (
              <>
                完成 <CornerDownLeft />
              </>
            )}
          </Button>
        </div>
      </div>
    </m.form>
  )
  if (!result) return content
  return (
    <Dialog label="确认提交页面结果" busy={save.isPending} onClose={cancel}>
      {content}
    </Dialog>
  )
}
