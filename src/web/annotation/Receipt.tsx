import { useReducedMotion } from 'motion/react'
import * as m from 'motion/react-m'
import { collapse, expand, hold, quick, stagger, surfaceRadius } from '../ui/tokens.ts'

/** The editor folds into the news that its note arrived. */
export function Receipt({ from, onDone }: { from: DOMRect; onDone: () => void }) {
  const reduced = useReducedMotion()
  const editor = {
    width: from.width,
    height: from.height,
    borderRadius: surfaceRadius,
    backgroundColor: 'var(--paper)',
  }
  const height = 36
  const pill = { width: 100, height, borderRadius: height / 2, backgroundColor: 'var(--ink)' }
  const exit = { ...expand, delay: hold }
  return (
    <m.div
      className="notice receipt"
      role="status"
      style={{ left: from.left + from.width / 2, top: from.top, x: '-50%' }}
      initial={{ ...(reduced ? pill : editor), opacity: 1, y: 0 }}
      animate={{ ...pill, opacity: 0, y: reduced ? 0 : -7 }}
      transition={{
        ...expand,
        height: collapse,
        backgroundColor: { ...quick, delay: stagger },
        opacity: exit,
        y: exit,
      }}
      onAnimationComplete={onDone}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <m.path
          d="m4 12 5 5 11-11"
          initial={reduced ? false : { pathLength: 0, opacity: 0 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ ...expand, delay: 2 * stagger }}
        />
      </svg>
      <m.span
        initial={reduced ? false : { opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...quick, delay: 3 * stagger }}
      >
        已提交
      </m.span>
    </m.div>
  )
}
