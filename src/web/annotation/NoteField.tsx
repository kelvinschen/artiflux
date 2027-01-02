import { CornerDownLeft } from 'lucide-react'
import type { ComponentProps } from 'react'
import { Button } from '../ui/index.tsx'
import type { Batch } from './useBatch.ts'
import type { useReviewWrite } from './useReviewWrite.ts'

interface Props extends Omit<ComponentProps<'textarea'>, 'onChange' | 'readOnly'> {
  save: Pick<ReturnType<typeof useReviewWrite>, 'locked' | 'isError' | 'reset'>
  onText: (text: string) => void
  onContinue?: () => void
}

export function NoteField({ save, onText, onContinue, onKeyDown, ...props }: Props) {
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
        if (onContinue && !e.metaKey && !e.ctrlKey) return onContinue()
        e.currentTarget.form?.requestSubmit()
      }}
    />
  )
}

export function NoteActions({
  batch,
  onStage,
  disabled,
}: {
  batch: Batch
  onStage?: () => void
  disabled?: boolean
}) {
  const { save, continuing, staged } = batch
  const count = staged.length + Number(!!onStage)
  return (
    <>
      {onStage && !save.retry && (
        <Button
          disabled={disabled || save.locked}
          onClick={onStage}
          aria-keyshortcuts={continuing ? 'Enter' : undefined}
        >
          {continuing ? '继续' : '暂存并继续'}
          {continuing && (
            <kbd aria-hidden>
              <CornerDownLeft />
            </kbd>
          )}
        </Button>
      )}
      <Button
        type="submit"
        className="primary"
        disabled={disabled || save.isPending || batch.invalid || !count}
        aria-keyshortcuts={continuing ? 'Control+Enter Meta+Enter' : 'Enter Control+Enter Meta+Enter'}
      >
        {batch.submitLabel}
        {staged.length > 0 && (
          <span key={count} className="note-count">
            {count}
          </span>
        )}
        <kbd aria-hidden>
          {continuing && (navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl')}
          <CornerDownLeft />
        </kbd>
      </Button>
    </>
  )
}
