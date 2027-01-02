import { useState } from 'react'
import type { BatchInput } from '../../core/model.ts'
import { writeBatch } from '../client.ts'
import { notify } from '../ui/index.tsx'
import { requestId, useReviewWrite } from './useReviewWrite.ts'

type Draft = BatchInput['notes'][number] & { contextImage?: Promise<string | undefined> }

async function submitBatch(input: Omit<BatchInput, 'notes'> & { notes: Draft[] }) {
  const notes = await Promise.all(
    input.notes.map(async ({ contextImage, ...note }) => {
      if (contextImage) note.png = await contextImage
      return note
    }),
  )
  return writeBatch({ ...input, notes })
}

/** Lives with one version page, across files and panel toggles. */
export function useBatch(ref: string, moved: boolean, onSubmitted: () => void) {
  const [staged, setStaged] = useState<Draft[]>([])
  const [remark, setRemark] = useState<Draft>()
  const [sent, setSent] = useState<string>()
  const save = useReviewWrite(submitBatch)
  const notes = remark?.message.trim() ? [...staged, remark] : staged
  const invalid = moved || notes.some((n) => !n.message.trim())
  function stage(note: Draft) {
    if (!note.message.trim() || save.locked) return
    setStaged([...staged, note])
    if (note === remark) setRemark(undefined)
  }
  function submit(extra?: Draft, done?: () => void) {
    if (save.isPending || invalid) return
    const batch = extra?.message.trim() ? [...notes, extra] : notes
    if (!batch.length) return
    save.mutate(save.retry ?? { ref, notes: batch, request_id: requestId() }, {
      onSuccess: ({ notes }) => {
        setStaged([])
        setRemark(undefined)
        setSent(notes.at(-1)?.split('@')[1])
        onSubmitted()
        if (done) done()
        else notify(`已提交 ${notes.length} 条标注`)
      },
    })
  }
  return {
    save,
    staged,
    stage,
    submit,
    submitLabel: save.retry ? '重试' : '提交',
    remark,
    setRemark,
    sent,
    notes,
    invalid,
    edit(index: number, message?: string) {
      setStaged(
        staged.flatMap((note, i) => (i !== index ? [note] : message === undefined ? [] : [{ ...note, message }])),
      )
      save.reset()
    },
  }
}

export type Batch = ReturnType<typeof useBatch>
