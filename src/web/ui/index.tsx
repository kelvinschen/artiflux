import { Toast } from '@base-ui/react/toast'
import { Tooltip } from '@base-ui/react/tooltip'
import { domAnimation, LazyMotion, MotionConfig, useReducedMotion } from 'motion/react'
import * as m from 'motion/react-m'
import type { ReactNode } from 'react'
import './styles.css'

export { Button } from '@base-ui/react/button'
export { Tabs } from '@base-ui/react/tabs'
export { MarkButton } from './MarkButton.tsx'
export { Dialog, Picker, PickerItem, Tool } from './overlays.tsx'

const notices = Toast.createToastManager()

export function notify(title: string) {
  notices.add({ title })
}

function Notices() {
  const { toasts } = Toast.useToastManager()
  return (
    <Toast.Portal>
      <Toast.Viewport className="notices">
        {toasts.map((toast) => (
          <Toast.Root key={toast.id} toast={toast} className="notice">
            <Toast.Title render={<span />} />
          </Toast.Root>
        ))}
      </Toast.Viewport>
    </Toast.Portal>
  )
}

export const expand = { duration: 0.235, ease: [0.2, 0.73, 0.22, 1] as const }

export function UIProvider({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user" transition={{ duration: 0.15, ease: expand.ease }}>
        <Toast.Provider toastManager={notices} timeout={2400} limit={1}>
          <Tooltip.Provider delay={400}>{children}</Tooltip.Provider>
          <Notices />
        </Toast.Provider>
      </MotionConfig>
    </LazyMotion>
  )
}

export function Receipt({ from, onDone }: { from: DOMRect; onDone: () => void }) {
  const reduced = useReducedMotion()
  const pill = { width: 100, height: 36, borderRadius: 18, backgroundColor: 'var(--ink)' }
  const exit = { ...expand, delay: 0.8 }
  return (
    <m.div
      className="notice receipt"
      role="status"
      style={{ left: from.left + from.width / 2, top: from.top, x: '-50%' }}
      initial={{
        ...(reduced
          ? pill
          : { width: from.width, height: from.height, borderRadius: 12, backgroundColor: 'var(--paper)' }),
        opacity: 1,
        y: 0,
      }}
      animate={{ ...pill, opacity: 0, y: reduced ? 0 : -7 }}
      transition={{
        ...expand,
        height: { ...expand, duration: 0.18 },
        backgroundColor: { delay: 0.055, duration: 0.15, ease: expand.ease },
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
          transition={{ ...expand, delay: 0.105 }}
        />
      </svg>
      <m.span
        initial={reduced ? false : { opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.16, duration: 0.15, ease: expand.ease }}
      >
        已提交
      </m.span>
    </m.div>
  )
}
