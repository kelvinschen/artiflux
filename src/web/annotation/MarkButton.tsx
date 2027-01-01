import { Check, MessageSquarePlus, Send, X } from 'lucide-react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { useEffect, useRef, useState } from 'react'
import { Button } from '../ui/index.tsx'
import { hold, quick } from '../ui/tokens.ts'
import { markShortcut } from './surface.ts'
import type { Batch } from './useBatch.ts'
import './MarkButton.css'

export function MarkButton({
  batch,
  editing,
  side,
  html,
  selectable,
  multi,
  active,
  onClick,
}: {
  batch: Batch
  editing: boolean
  side: boolean
  html: boolean
  selectable: boolean
  multi: boolean
  active: boolean
  onClick: (rect: DOMRect, keys: boolean) => void
}) {
  const button = useRef<HTMLButtonElement>(null)
  const [peek, setPeek] = useState(false)
  const [submitted, setSubmitted] = useState(0)
  const count = batch.notes.length
  const finish = count > 0 && (active || !selectable)
  const hidden = editing || (side && finish)
  const saved = submitted > 0
  const badge = submitted || count
  const Icon = saved ? Check : finish ? Send : active ? X : MessageSquarePlus
  const label = finish || saved ? batch.submitLabel : active ? '标注中' : '标注'

  useEffect(() => {
    if (active || finish || hidden) return
    function shortcut(e: KeyboardEvent) {
      if (markShortcut(e)) button.current?.click()
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [active, finish, hidden])

  return (
    <>
      <span role="status" className="sr">
        {saved && '已提交'}
        {!hidden &&
          active &&
          (finish
            ? `已添加 ${count} 条标注，A 或 Esc 暂停。`
            : '标注中。用方向键选择内容，回车写意见，A 或 Esc 退出。')}
      </span>
      <Button
        ref={button}
        className="capsule"
        inert={hidden}
        aria-hidden={hidden}
        aria-busy={finish && batch.save.isPending}
        aria-pressed={selectable && !finish ? active : undefined}
        aria-keyshortcuts={finish ? undefined : active ? 'A Escape' : 'A'}
        disabled={batch.save.isPending || (finish && batch.invalid)}
        data-active={active || finish || saved}
        data-expanded={!hidden && !saved && (active || peek || count > 0)}
        onPointerMove={(e) => setPeek(!active && e.pointerType === 'mouse')}
        onPointerLeave={() => setPeek(false)}
        onFocus={(e) => setPeek(!active && e.target.matches(':focus-visible'))}
        onBlur={() => setPeek(false)}
        onClick={(e) => {
          setPeek(false)
          if (finish) return batch.submit(undefined, () => setSubmitted(count))
          setSubmitted(0)
          // A click without a pointer comes from Enter, Space or the shortcut.
          onClick(e.currentTarget.getBoundingClientRect(), e.detail === 0)
        }}
      >
        {!count && <span className="sr">{html ? '点选页面元素' : '标注文件'} </span>}
        <span className="glyph">
          <AnimatePresence initial={false}>
            <m.span
              key={saved ? 'saved' : label}
              initial={{ opacity: 0, rotate: -12, scale: 0.76 }}
              animate={{ opacity: saved ? [0, 1, 1] : 1, rotate: 0, scale: 1 }}
              transition={saved ? { opacity: { duration: hold, times: [0, 0.22, 1] } } : undefined}
              onAnimationComplete={saved ? () => setSubmitted(0) : undefined}
              exit={{ opacity: 0, rotate: 8, scale: 0.8, transition: quick }}
            >
              <Icon />
            </m.span>
          </AnimatePresence>
        </span>
        <span className="mark-copy" aria-hidden={saved}>
          <span key={label} className="mark-label">
            {label}
          </span>
          {badge ? (
            <span key={badge} className="note-count">
              {badge}
            </span>
          ) : active && multi ? (
            <span className="multi-hint">
              <kbd>Shift</kbd> 多选
            </span>
          ) : (
            <kbd aria-hidden>{active ? 'Esc' : 'A'}</kbd>
          )}
        </span>
      </Button>
    </>
  )
}
