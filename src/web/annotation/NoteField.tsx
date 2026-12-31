import type { ComponentProps } from 'react'
import type { useReviewWrite } from './useReviewWrite.ts'

interface Props extends Omit<ComponentProps<'textarea'>, 'onChange' | 'readOnly'> {
  save: Pick<ReturnType<typeof useReviewWrite>, 'locked' | 'isError' | 'reset'>
  onText: (text: string) => void
  onComplete?: () => void
}

export function NoteField({ save, onText, onComplete, onKeyDown, ...props }: Props) {
  return (
    <textarea
      {...props}
      readOnly={save.locked}
      onChange={(e) => {
        onText(e.target.value)
        if (save.isError) save.reset()
      }}
      onKeyDown={(e) => {
        onKeyDown?.(e)
        if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
        e.preventDefault()
        if (onComplete && (e.metaKey || e.ctrlKey)) return onComplete()
        e.currentTarget.form?.requestSubmit()
      }}
    />
  )
}
