import { Dialog as BaseDialog } from '@base-ui/react/dialog'
import { Popover } from '@base-ui/react/popover'
import { Tooltip } from '@base-ui/react/tooltip'
import * as m from 'motion/react-m'
import type { ReactNode } from 'react'

const enter = { initial: { opacity: 0, y: 4, scale: 0.985 }, animate: { opacity: 1, y: 0, scale: 1 } }

export function Tool({ label, ...props }: Tooltip.Trigger.Props & { label: string }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger type={props.render ? undefined : 'button'} className="icon" aria-label={label} {...props} />
      <Tooltip.Portal>
        <Tooltip.Positioner sideOffset={6} collisionPadding={8}>
          <Tooltip.Popup role="tooltip" className="hint">
            {label}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}

export function Picker({
  label,
  className,
  trigger,
  children,
}: {
  label: string
  className: string
  trigger: ReactNode
  children: ReactNode
}) {
  return (
    <Popover.Root>
      <Popover.Trigger aria-label={label} className={className}>
        {trigger}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner align="start" sideOffset={7} collisionPadding={10}>
          <Popover.Popup aria-label={label} className="options" render={<m.div {...enter} />}>
            {children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

export const PickerItem = Popover.Close

export function Dialog({
  label,
  busy,
  onClose,
  children,
}: {
  label: string
  busy: boolean
  onClose: () => void
  children: ReactNode
}) {
  return (
    <BaseDialog.Root
      open
      onOpenChange={(open, event) => {
        if (busy) event.cancel()
        else if (!open) onClose()
      }}
    >
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="backdrop" />
        <BaseDialog.Viewport className="overlay">
          <BaseDialog.Popup className="dialog" aria-label={label} render={<m.div {...enter} />}>
            {children}
          </BaseDialog.Popup>
        </BaseDialog.Viewport>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  )
}

Dialog.Close = BaseDialog.Close
