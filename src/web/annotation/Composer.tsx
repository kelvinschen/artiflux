import { ChevronRight, X } from 'lucide-react'
import { useReducedMotion } from 'motion/react'
import * as m from 'motion/react-m'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import type { Revision } from '../../core/model.ts'
import { Tool } from '../ui/index.tsx'
import { collapse, expand, space, stagger } from '../ui/tokens.ts'
import { NoteActions, NoteField } from './NoteField.tsx'
import { contextOf, labelOf, pageName, quoteOf } from './note.ts'
import type { Pick } from './surface.ts'
import type { Batch } from './useBatch.ts'
import { useBeside } from './useBeside.ts'
import './Composer.css'

const collapsed = { height: 0, marginBottom: 0, opacity: 0 }
const collapseTransition = {
  ...collapse,
  opacity: { ...collapse, delay: stagger, duration: collapse.duration - stagger },
}

interface Props {
  pick: Pick
  batch: Batch
  view: Revision
  file: string
  inline?: boolean
  extending?: boolean
  closing?: boolean
  onCollapse: () => void
  onFinish: (receipt?: DOMRect) => void
}

/** Where a note on a selection is written: beside it, or inside the notes panel. */
export function Composer({ pick, batch, view, file, inline, extending, closing, onCollapse, onFinish }: Props) {
  const [text, setText] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()
  const beside = useBeside(pick, body, closing)
  const { positions, png, contextImage, box, extendable } = pick
  const aspectRatio = png && box?.height ? box.width / box.height : undefined
  const { save } = batch
  const input = { target: file, positions, png, contextImage, message: text.trim() }
  function close() {
    if (reduced) onFinish()
    else onCollapse()
  }
  function cancel() {
    save.cancel()
    close()
  }
  const label = <span className="truncate">{labelOf(positions) ?? pageName(view, file)}</span>
  const context = contextOf(positions)
  const disabled = closing || save.isPending || !text.trim()
  function stage() {
    if (disabled || save.locked) return
    batch.stage(input)
    close()
  }
  const dismiss = useEffectEvent((e: KeyboardEvent | PointerEvent) => {
    if (e instanceof KeyboardEvent) {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return
      e.preventDefault()
    } else {
      if (!(e.target instanceof Element) || form.current?.contains(e.target) || e.target.closest('.gate,.moved'))
        return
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
    if (!closing) setText('')
  }, [closing])
  useLayoutEffect(() => {
    if (closing || extending) return
    // Shift can be released while a text drag is still in progress.
    if (document.activeElement?.closest('[data-selecting], [data-adjusts="drag"]')) return
    const content = body.current!
    if (inline) content.scrollIntoView({ block: 'nearest' })
    if (positions.length > 1) content.scrollTop = content.scrollHeight
    field.current?.focus({ preventScroll: true })
  }, [inline, pick, closing, extending])
  const editor = (
    <m.form
      ref={form}
      inert={closing}
      aria-hidden={closing}
      aria-label="添加标注"
      className={`composer ${inline ? 'inline-editor' : 'floating-editor'}`}
      initial={reduced ? false : { ...collapsed, opacity: 0.45 }}
      animate={closing ? collapsed : { height: 'auto', marginBottom: inline ? space(12) : 0, opacity: 1 }}
      transition={closing ? collapseTransition : expand}
      onAnimationComplete={closing ? () => onFinish() : undefined}
      onSubmit={(e) => {
        e.preventDefault()
        if (!disabled) batch.submit(input, () => onFinish(form.current?.getBoundingClientRect()))
      }}
    >
      <div ref={body} className="composer-content">
        <div className="between composer-head">
          {context ? (
            <details>
              <summary>
                {label}
                <ChevronRight className="disclosure" />
                <span className="sr">页面上下文</span>
              </summary>
              <code>{context}</code>
            </details>
          ) : (
            label
          )}
          <Tool label="取消" hint="取消 · Esc" disabled={save.isPending} onClick={cancel}>
            <X />
          </Tool>
        </div>
        {pick.hint && <small>{pick.hint}</small>}
        {png && (
          <img
            className="crop"
            src={png}
            alt="标注截图"
            width={box?.width || undefined}
            style={
              aspectRatio ? { aspectRatio, maxWidth: `min(100%, var(--crop-height) * ${aspectRatio})` } : undefined
            }
          />
        )}
        {positions.map((p, i) => {
          const quote = quoteOf(p)
          return quote && <blockquote key={i}>{quote}</blockquote>
        })}
        {!png && (positions[0]?.type === 'region' || positions[0]?.type === 'canvas_region') && (
          <small>未能生成截图，将保留选区位置</small>
        )}
        <NoteField
          save={save}
          onText={setText}
          onContinue={batch.continuing ? stage : undefined}
          ref={field}
          value={text}
          aria-label="标注意见"
          placeholder="写下意见…"
          rows={2}
        />
        {save.warning && <p role="alert">{save.warning}</p>}
        <div className="actions">
          <NoteActions batch={batch} onStage={stage} disabled={disabled} />
        </div>
      </div>
    </m.form>
  )
  if (inline) return editor
  return (
    <div className="beside" data-extending={extending || undefined} {...beside}>
      {editor}
    </div>
  )
}
