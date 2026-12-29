import { Popover } from '@base-ui/react/popover'
import { CircleAlert, CircleCheck, CircleDashed } from 'lucide-react'
import { useState } from 'react'
import type { Review, Revision } from '../core/model.ts'
import { requestId, useReviewWrite, writeReview } from './client.ts'
import { signature, verdicts } from './review.ts'
import { Button, notify } from './ui/index.tsx'

export function VerdictIcon({ verdict }: { verdict?: Review['verdict'] }) {
  const Icon = verdict ? { approved: CircleCheck, changes_requested: CircleAlert }[verdict] : CircleDashed
  return <Icon />
}

/** Tell whoever delivered this version that the review is done. */
export function ReviewMenu({ view, pending }: { view: Revision & { review?: Review }; pending: number }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const save = useReviewWrite(writeReview)
  const { review } = view
  const state = review ? verdicts[review.verdict] : '评审'
  function submit(verdict: Review['verdict']) {
    save.mutate(
      save.retry ?? { ref: view.ref, verdict, message: text.trim() || undefined, request_id: requestId() },
      {
        onSuccess() {
          setText('')
          setOpen(false)
          notify(`已提交结论 · ${verdicts[verdict]}`)
        },
      },
    )
  }
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (save.isPending) return
        if (!next) save.cancel()
        setOpen(next)
      }}
    >
      <Popover.Trigger className="verdict" aria-label={`评审结论 · ${state}`} data-verdict={review?.verdict}>
        {review && <VerdictIcon verdict={review.verdict} />}
        {state}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner align="end" sideOffset={7} collisionPadding={10}>
          <Popover.Popup aria-label="评审结论" className="options verdict-form">
            <strong>#{view.ref.split('@')[1]} 的评审结论</strong>
            {review && (
              <div className="verdict-now">
                {verdicts[review.verdict]} <small>{signature(review)}</small>
                {review.message && <p>{review.message}</p>}
              </div>
            )}
            {pending > 0 && <small>还有 {pending} 条待处理标注，提交结论不会关闭它们</small>}
            <textarea
              rows={3}
              aria-label="整版意见"
              placeholder="整版意见（可选）…"
              value={text}
              readOnly={save.locked}
              onChange={(e) => {
                setText(e.target.value)
                if (save.isError) save.reset()
              }}
            />
            {save.warning && <p role="alert">{save.warning}</p>}
            <div className="actions">
              {save.retry ? (
                <Button className="primary" disabled={save.isPending} onClick={() => submit(save.retry!.verdict)}>
                  重试
                </Button>
              ) : (
                <>
                  <Button disabled={save.isPending} onClick={() => submit('changes_requested')}>
                    需修改
                  </Button>
                  <Button className="primary" disabled={save.isPending} onClick={() => submit('approved')}>
                    通过
                  </Button>
                </>
              )}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
