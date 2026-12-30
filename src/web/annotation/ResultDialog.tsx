import { useEffect, useState } from 'react'
import { writeResult } from '../client.ts'
import { Button, Dialog, notify } from '../ui/index.tsx'
import type { Result } from './surface.ts'
import { requestId, useReviewWrite } from './useReviewWrite.ts'

interface Props {
  result: Result
  reference: string
  file: string
  onDone: () => void
}

/** A page proposed a value. Nothing is saved until the reviewer confirms it here. */
export function ResultDialog({ result, reference, file, onDone }: Props) {
  const save = useReviewWrite(writeResult)
  // The page chose when this dialog appears. Its button must not catch a click meant for the page.
  const [armed, arm] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => arm(true), 600)
    return () => clearTimeout(timer)
  }, [])
  const disabled = save.isPending || !armed
  function cancel() {
    save.cancel()
    result.answer(false)
    onDone()
  }
  return (
    <Dialog label="确认提交页面结果" busy={save.isPending} onClose={cancel}>
      <form
        aria-label="页面结果"
        className="composer"
        onSubmit={(e) => {
          e.preventDefault()
          if (disabled) return
          const { key, payload } = result
          save.mutate(save.retry ?? { ref: reference, target: file, key, payload, request_id: requestId() }, {
            onSuccess: () => {
              result.answer(true)
              notify('已提交页面结果')
              onDone()
            },
          })
        }}
      >
        <strong>确认提交页面结果</strong>
        <p>
          {file} · {result.key}
        </p>
        <pre>{JSON.stringify(result.payload, null, 2)}</pre>
        {save.warning && <p role="alert">{save.warning}</p>}
        <div className="actions">
          <Dialog.Close disabled={save.isPending}>取消</Dialog.Close>
          <Button type="submit" className="primary" disabled={disabled}>
            {save.retry ? '重试提交' : '确认提交'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
