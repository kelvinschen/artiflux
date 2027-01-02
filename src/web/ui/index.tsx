import { Toast } from '@base-ui/react/toast'
import { Tooltip } from '@base-ui/react/tooltip'
import { domAnimation, LazyMotion, MotionConfig } from 'motion/react'
import type { ReactNode } from 'react'
import { quick } from './tokens.ts'

export { Button } from '@base-ui/react/button'
export { Tabs } from '@base-ui/react/tabs'
export { Dialog, Picker, PickerItem, Tool } from './overlays.tsx'

const notices = Toast.createToastManager()

export function notify(title: string, undo?: () => void) {
  notices.add({
    title,
    timeout: undo ? 7000 : undefined,
    actionProps: undo ? { children: '撤销', onClick: undo } : undefined,
  })
}

function Notices() {
  const { toasts } = Toast.useToastManager()
  return (
    <Toast.Portal>
      <Toast.Viewport className="notices">
        {toasts.map((toast) => (
          <Toast.Root key={toast.id} toast={toast} className="notice">
            <Toast.Title render={<span />} />
            <Toast.Action className="undo" />
          </Toast.Root>
        ))}
      </Toast.Viewport>
    </Toast.Portal>
  )
}

export function UIProvider({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user" transition={quick}>
        <Toast.Provider toastManager={notices} timeout={2400} limit={1}>
          <Tooltip.Provider delay={400}>{children}</Tooltip.Provider>
          <Notices />
        </Toast.Provider>
      </MotionConfig>
    </LazyMotion>
  )
}

export function scrollBehavior(): ScrollBehavior {
  return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
}
