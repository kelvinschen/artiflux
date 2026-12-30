import { MessageSquarePlus, X } from 'lucide-react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { useEffect, useRef, useState } from 'react'
import { Button } from '../ui/index.tsx'
import './MarkButton.css'

export function MarkButton({
  html,
  selectable,
  multi,
  active,
  keys,
  onClick,
}: {
  html: boolean
  selectable: boolean
  multi: boolean
  active: boolean
  keys: boolean
  onClick: (rect: DOMRect, keys: boolean) => void
}) {
  const button = useRef<HTMLButtonElement>(null)
  const [peek, setPeek] = useState(false)
  const Icon = active ? X : MessageSquarePlus

  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (e.key !== 'a' || e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.isComposing || e.defaultPrevented)
        return
      if (
        e.target instanceof Element &&
        e.target.closest('input:not([type="range"]), textarea, [contenteditable]')
      )
        return
      if (!active && !document.querySelector('[role="dialog"]')) button.current?.click()
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [active])

  return (
    <>
      <span role="status" className="sr">
        {active && '标注中。用方向键选择内容，回车写意见，Esc 退出。'}
      </span>
      <Button
        ref={button}
        className="capsule"
        aria-pressed={selectable ? active : undefined}
        aria-keyshortcuts={active ? 'Escape' : 'A'}
        data-expanded={active || peek}
        onPointerEnter={(e) => setPeek(!active && e.pointerType === 'mouse')}
        onPointerLeave={() => setPeek(false)}
        onFocus={(e) => setPeek(!active && e.target.matches(':focus-visible'))}
        onBlur={() => setPeek(false)}
        onClick={(e) => {
          setPeek(false)
          // A click without a pointer comes from Enter, Space or the shortcut.
          onClick(e.currentTarget.getBoundingClientRect(), e.detail === 0)
        }}
      >
        <span className="sr">{html ? '点选页面元素' : '标注文件'} </span>
        <span className="glyph">
          <AnimatePresence initial={false}>
            <m.span
              key={String(active)}
              initial={{ opacity: 0, rotate: -12, scale: 0.76 }}
              animate={{ opacity: 1, rotate: 0, scale: 1 }}
              exit={{ opacity: 0, rotate: 8, scale: 0.8 }}
            >
              <Icon />
            </m.span>
          </AnimatePresence>
        </span>
        <span className="mark-label">标注{active && '中'}</span>
        {active && keys ? (
          <span className="multi-hint">
            <kbd>↑↓</kbd> 选择
          </span>
        ) : active && multi ? (
          <span className="multi-hint">
            <kbd>Shift</kbd> 多选
          </span>
        ) : (
          <kbd>{active ? 'Esc' : 'A'}</kbd>
        )}
      </Button>
    </>
  )
}
