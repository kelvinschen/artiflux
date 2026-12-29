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

export function UIProvider({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user" transition={{ duration: 0.15, ease: [0.2, 0.73, 0.22, 1] }}>
        <Toast.Provider toastManager={notices} timeout={2400} limit={1}>
          <Tooltip.Provider delay={400}>{children}</Tooltip.Provider>
          <Notices />
        </Toast.Provider>
      </MotionConfig>
    </LazyMotion>
  )
}

export function Receipt({ from, children, onDone }: { from: DOMRect; children: ReactNode; onDone: () => void }) {
  const reduced = useReducedMotion()
  const x = Math.max(8, Math.min(innerWidth - 114, from.left + from.width / 2 - 53))
  return (
    <m.div
      className="notice receipt"
      role="status"
      initial={
        reduced
          ? { opacity: 0 }
          : {
              left: from.left,
              top: from.top,
              width: from.width,
              height: from.height,
              borderRadius: 12,
              backgroundColor: 'var(--paper)',
              opacity: 1,
            }
      }
      animate={{
        left: x,
        top: from.top + Math.min(38, from.height / 3),
        width: 106,
        height: 36,
        borderRadius: 22,
        backgroundColor: 'var(--ink)',
        opacity: [1, 1, 1, 0],
        y: reduced ? 0 : [0, 0, 0, -6],
      }}
      transition={{
        duration: reduced ? 0 : 0.235,
        backgroundColor: reduced ? { duration: 0 } : { delay: 0.055, duration: 0.16 },
        opacity: { duration: 1.1, times: [0, 0.2, 0.75, 1] },
        y: { duration: 1.1, times: [0, 0.2, 0.75, 1] },
      }}
      onAnimationComplete={onDone}
    >
      <m.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.13, duration: 0.12 }}>
        {children}
      </m.span>
    </m.div>
  )
}
