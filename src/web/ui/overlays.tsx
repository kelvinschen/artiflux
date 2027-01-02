import { Dialog as BaseDialog } from '@base-ui/react/dialog'
import { Popover } from '@base-ui/react/popover'
import { Tooltip } from '@base-ui/react/tooltip'
import type { ReactNode } from 'react'
import { space } from './tokens.ts'

export function Tool({
  label,
  hint = label,
  ...props
}: Tooltip.Trigger.Props & { label: string; hint?: ReactNode }) {
  return (
    <Tooltip.Root disabled={hint === null}>
      <Tooltip.Trigger type={props.render ? undefined : 'button'} className="icon" aria-label={label} {...props} />
      <Tooltip.Portal>
        <Tooltip.Positioner sideOffset={space(6)} collisionPadding={space(8)}>
          <Tooltip.Popup role="tooltip" className="hint">
            {hint}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}

export function Picker({
  label,
  value,
  sideOffset = 7,
  initialFocus,
  className,
  trigger,
  children,
}: {
  label: string
  /** What the trigger shows, so its accessible name can include it. */
  value?: string
  sideOffset?: number
  initialFocus?: Popover.Popup.Props['initialFocus']
  className: string
  trigger: ReactNode
  children: ReactNode
}) {
  return (
    <Popover.Root>
      <Popover.Trigger aria-label={value ? `${label} ${value}` : label} className={className}>
        {trigger}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner align="start" sideOffset={space(sideOffset)} collisionPadding={space(10)}>
          <Popover.Popup aria-label={label} className="options" initialFocus={initialFocus}>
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
  open = true,
  onClose,
  onClosed,
  children,
}: {
  label: string
  busy: boolean
  open?: boolean
  onClose: () => void
  onClosed?: () => void
  children: ReactNode
}) {
  return (
    <BaseDialog.Root
      open={open}
      onOpenChangeComplete={(visible) => {
        if (!visible) onClosed?.()
      }}
      onOpenChange={(open, event) => {
        if (busy) event.cancel()
        else if (!open) onClose()
      }}
    >
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="backdrop" />
        <BaseDialog.Viewport className="overlay">
          <BaseDialog.Popup className="dialog" aria-label={label}>
            {children}
          </BaseDialog.Popup>
        </BaseDialog.Viewport>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  )
}

Dialog.Close = BaseDialog.Close
