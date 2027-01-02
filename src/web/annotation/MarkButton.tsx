import { Check, MessageSquare, Send } from 'lucide-react'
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
  finish,
  html,
  selectable,
  multi,
  active,
  onClick,
}: {
  batch: Batch
  editing: boolean
  finish: boolean
  html: boolean
  selectable: boolean
  multi: boolean
  active: boolean
  onClick: (rect: DOMRect, keys: boolean) => void
}) {
  const button = useRef<HTMLButtonElement>(null)
  const [submitted, setSubmitted] = useState(0)
  const count = batch.staged.length
  const saved = submitted > 0
  const badge = submitted || count
  const label = finish || saved ? batch.submitLabel : '标注'
  const hint = active ? 'Esc' : 'A'

  useEffect(() => {
    if (active || finish || editing) return
    function shortcut(e: KeyboardEvent) {
      if (markShortcut(e)) button.current?.click()
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [active, finish, editing])

  return (
    <>
      <span role="status" className="sr">
        {saved && '已提交'}
        {!editing &&
          active &&
          (finish
            ? `已添加 ${count} 条标注，A 或 Esc 暂停。`
            : '标注中。用方向键选择内容，回车写意见，A 或 Esc 退出。')}
      </span>
      <Button
        ref={button}
        className="capsule"
        aria-label={count ? `${label} ${count}` : undefined}
        aria-busy={finish && batch.save.isPending}
        aria-pressed={selectable && !finish ? active : undefined}
        aria-keyshortcuts={finish ? undefined : active ? 'A Escape' : 'A'}
        disabled={batch.save.isPending || (finish && batch.invalid)}
        data-active={active || finish || saved}
        onClick={(e) => {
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
              initial={{ opacity: 0 }}
              animate={{ opacity: saved ? [0, 1, 1] : 1 }}
              transition={saved ? { opacity: { duration: hold, times: [0, 0.22, 1] } } : quick}
              onAnimationComplete={saved ? () => setSubmitted(0) : undefined}
              exit={{ opacity: 0, transition: quick }}
            >
              {saved ? (
                <Check />
              ) : finish ? (
                <Send />
              ) : (
                <MessageSquare className="mark-icon" aria-hidden>
                  <path className="mark-cross" d="M4 12h16M12 4v16" />
                </MessageSquare>
              )}
            </m.span>
          </AnimatePresence>
        </span>
        <span className="mark-copy" aria-hidden={saved}>
          <span className="mark-label">
            {label}
            {!badge && <span aria-hidden={!active}>中</span>}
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
            <kbd key={hint} aria-hidden>
              {hint}
            </kbd>
          )}
        </span>
      </Button>
    </>
  )
}
