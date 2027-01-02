import { Trash2 } from 'lucide-react'
import { useRef } from 'react'
import type { Revision } from '../../core/model.ts'
import { Button, Tool } from '../ui/index.tsx'
import { NoteActions, NoteField } from './NoteField.tsx'
import { labelOf, pageName, quoteOf } from './note.ts'
import type { Batch } from './useBatch.ts'
import './Remark.css'

type Props = { view: Revision; batch: Batch }

export function Staged({ view, batch }: Props) {
  if (!batch.staged.length) return null
  return (
    <section className="staged" aria-label="暂存标注">
      <h3>
        暂存 · {batch.staged.length} <small>仅此窗口可见</small>
      </h3>
      {batch.staged.map((note, i) => (
        <div className="draft-note" key={i}>
          <div className="between">
            <small className="truncate" title={note.target}>
              {[pageName(view, note.target), labelOf(note.positions ?? [])].filter(Boolean).join(' · ')}
            </small>
            <Tool label={`删除暂存标注 ${i + 1}`} disabled={batch.save.locked} onClick={() => batch.edit(i)}>
              <Trash2 />
            </Tool>
          </div>
          {note.positions?.map((p, j) => {
            const quote = quoteOf(p)
            return quote && <blockquote key={j}>{quote}</blockquote>
          })}
          {note.png && <img className="crop" src={note.png} alt="标注截图" />}
          <textarea
            aria-label={`暂存标注 ${i + 1}`}
            rows={1}
            value={note.message}
            readOnly={batch.save.locked}
            onChange={(e) => batch.edit(i, e.target.value)}
            aria-invalid={!note.message.trim()}
          />
        </div>
      ))}
    </section>
  )
}

export function Remark({ view, file, batch }: Props & { file: string }) {
  const field = useRef<HTMLTextAreaElement>(null)
  const { remark, save } = batch
  const draft = remark?.message.trim() ? remark : undefined
  const target = draft?.target ?? file
  const about = pageName(view, target)
  function stage() {
    if (!draft) return
    batch.stage(draft)
    field.current?.focus()
  }
  return (
    <form
      className="remark"
      onSubmit={(e) => {
        e.preventDefault()
        batch.submit(remark)
      }}
    >
      <NoteField
        ref={field}
        save={save}
        onContinue={batch.continuing ? stage : undefined}
        value={remark?.message ?? ''}
        onText={(message) => batch.setRemark(message ? { message, target } : undefined)}
        aria-label="直接写一条"
        aria-describedby="remark-about"
        placeholder="写下意见…"
        rows={1}
        disabled={!target}
      />
      {save.warning && <p role="alert">{save.warning}</p>}
      <div className="between">
        <small className="truncate" id="remark-about" title={about}>
          {about}
        </small>
        <div className="actions">
          {save.retry && (
            <Button disabled={save.isPending} onClick={save.cancel}>
              取消
            </Button>
          )}
          <NoteActions batch={batch} onStage={draft ? stage : undefined} />
        </div>
      </div>
    </form>
  )
}
