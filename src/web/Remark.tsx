import { CornerDownLeft } from 'lucide-react'
import { useState } from 'react'
import { requestId, useReviewWrite, writeAnnotation } from './client.ts'
import { Button } from './ui/index.tsx'

interface Props {
  reference: string
  /** Without one, the remark is about the whole version. */
  file?: string
  hidden: boolean
  onSaved: (id: string) => void
}

/** Say something about a whole file or version, without selecting anything first. */
export function Remark({ reference, file, hidden, onSaved }: Props) {
  const [id, version] = reference.split('@')
  // Closing the panel or opening an older note must not cost a half-written remark.
  const key = `remark-${id}`
  const [text, setText] = useState(() => sessionStorage.getItem(key) ?? '')
  function write(value: string) {
    setText(value)
    sessionStorage.setItem(key, value)
  }
  const save = useReviewWrite(async (input: Parameters<typeof writeAnnotation>[0]) => {
    const saved = await writeAnnotation(input)
    write('')
    return saved
  })
  // An unconfirmed remark keeps the file it was written for.
  const target = save.locked ? save.variables?.target : file
  return (
    <form
      className="remark"
      hidden={hidden}
      onSubmit={(e) => {
        e.preventDefault()
        if (save.isPending || !text.trim()) return
        save.mutate(save.retry ?? { ref: reference, target, message: text.trim(), request_id: requestId() }, {
          onSuccess: (saved) => onSaved(saved.id),
        })
      }}
    >
      <textarea
        aria-label="直接写一条"
        aria-describedby="remark-about"
        placeholder="写下想法或疑问…"
        rows={1}
        value={text}
        readOnly={save.locked}
        onChange={(e) => {
          write(e.target.value)
          if (save.isError) save.reset()
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
          e.preventDefault()
          e.currentTarget.form?.requestSubmit()
        }}
      />
      {save.warning && <p role="alert">{save.warning}</p>}
      <div className="between">
        <small className="truncate" id="remark-about" title={target}>
          关于 {target?.split('/').at(-1) ?? `整个版本 #${version}`}
        </small>
        <div className="actions">
          {save.retry && (
            <Button disabled={save.isPending} onClick={save.cancel}>
              取消
            </Button>
          )}
          <Button type="submit" className="primary" disabled={save.isPending || !text.trim()}>
            {save.retry ? (
              '重试'
            ) : (
              <>
                发送 <CornerDownLeft />
              </>
            )}
          </Button>
        </div>
      </div>
    </form>
  )
}
