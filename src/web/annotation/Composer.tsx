import { CornerDownLeft } from 'lucide-react'
import { useReducedMotion } from 'motion/react'
import * as m from 'motion/react-m'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { writeAnnotation } from '../client.ts'
import { Button, expand } from '../ui/index.tsx'
import { NoteField } from './NoteField.tsx'
import { contextOf, labelOf } from './note.ts'
import type { Pick } from './surface.ts'
import { requestId, useReviewWrite } from './useReviewWrite.ts'

const collapsed = { height: 0, marginBottom: 0, opacity: 0 }
const collapseTransition = {
  ...expand,
  duration: 0.18,
  opacity: { delay: 0.055, duration: 0.125, ease: expand.ease },
}

interface Props {
  pick: Pick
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
  if (pick.controls) bottom = Math.min(bottom, pick.controls.getBoundingClientRect().top - 6)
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

/** Where a note on a selection is written: beside it, or inside the notes panel. */
export function Composer({ pick, reference, file, inline, closing, onCancel, onFinish }: Props) {
  const [text, setText] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()
  const { positions, png, box, extendable } = pick
  const aspectRatio = png && box?.height ? box.width / box.height : undefined
  const save = useReviewWrite(writeAnnotation)
  function cancel() {
    save.cancel()
    if (reduced) onFinish()
    else onCancel()
  }
  const context = contextOf(positions)
  const disabled = closing || save.isPending || !text.trim()
  const dismiss = useEffectEvent((e: KeyboardEvent | PointerEvent) => {
    if (e instanceof KeyboardEvent) {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return
      e.preventDefault()
    } else {
      if (!(e.target instanceof Element) || form.current?.contains(e.target)) return
      const adjusts = e.target.closest<HTMLElement>('[data-adjusts]')?.dataset.adjusts
      const adjusting = adjusts === 'drag' || (adjusts === 'shift' && e.shiftKey && extendable)
      if (adjusting && !save.locked) return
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
      if (adjusting) return
      // Reading elsewhere must not cost the reviewer a written opinion.
      if (text.trim()) return field.current?.focus()
    }
    if (!save.isPending) cancel()
  })
  useEffect(() => {
    if (closing) return
    window.addEventListener('keydown', dismiss)
    document.addEventListener('pointerdown', dismiss, true)
    return () => {
      window.removeEventListener('keydown', dismiss)
      document.removeEventListener('pointerdown', dismiss, true)
    }
  }, [closing])
  // A fresh selection can interrupt the previous editor's exit.
  useLayoutEffect(() => {
    if (closing) return
    form.current?.removeAttribute('data-extending')
    setText('')
  }, [closing])
  useLayoutEffect(() => {
    const node = form.current
    const content = body.current
    if (!node || !content || closing) return
    if (inline) content.scrollIntoView({ block: 'nearest' })
    if (!document.activeElement?.matches('[data-adjusts="drag"]')) field.current?.focus({ preventScroll: true })
    if (inline) return
    // Anchor to the final content height while only the frame unfolds.
    const place = () => placeEditor(node, content.offsetHeight, pick)
    place()
    const observer = new ResizeObserver(place)
    observer.observe(content)
    const controller = new AbortController()
    const { signal } = controller
    window.addEventListener('resize', place, { signal })
    visualViewport?.addEventListener('resize', place, { signal })
    if (extendable) {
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
  }, [inline, pick, closing])
  return (
    <m.form
      ref={form}
      inert={closing}
      aria-label="添加标注"
      className={`composer ${inline ? 'inline-editor' : 'floating-editor'}`}
      initial={reduced ? false : { ...collapsed, opacity: 0.45 }}
      animate={closing ? collapsed : { height: 'auto', marginBottom: inline ? 12 : 0, opacity: 1 }}
      transition={closing ? collapseTransition : expand}
      onAnimationComplete={closing ? () => onFinish() : undefined}
      onSubmit={(e) => {
        e.preventDefault()
        if (disabled) return
        const input = {
          ref: reference,
          target: file,
          positions,
          png,
          message: text.trim(),
          request_id: requestId(),
        }
        save.mutate(save.retry ?? input, {
          onSuccess: () => onFinish(form.current?.getBoundingClientRect()),
        })
      }}
    >
      <div ref={body} className="composer-content">
        <div className="between">
          <code className="truncate">{labelOf(positions) ?? file}</code>
        </div>
        {pick.controls && !positions.some((p) => 'end_time' in p && p.end_time) && (
          <small>拖动进度条上的把手，可标到之后的某一刻</small>
        )}
        {png && (
          <img
            className="crop"
            src={png}
            alt="框选截图"
            width={box?.width || undefined}
            style={
              aspectRatio ? { aspectRatio, maxWidth: `min(100%, var(--crop-height) * ${aspectRatio})` } : undefined
            }
          />
        )}
        {positions.map((p, i) => 'quote' in p && p.quote && <blockquote key={i}>{p.quote}</blockquote>)}
        {context && (
          <code className="context truncate" title={context}>
            {context}
          </code>
        )}
        {!png && positions[0]?.type === 'region' && <small>未能生成截图，将保留选区位置</small>}
        <NoteField
          save={save}
          onText={setText}
          ref={field}
          value={text}
          aria-label="标注意见"
          placeholder="写下想法或疑问…"
          rows={3}
        />
        {save.warning && <p role="alert">{save.warning}</p>}
        <div className="actions">
          <Button disabled={save.isPending} onClick={cancel}>
            取消
          </Button>
          <Button type="submit" className="primary" disabled={disabled}>
            {save.retry ? (
              '重试'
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
}
