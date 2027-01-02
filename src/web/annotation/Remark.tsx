import { CornerDownLeft, Trash2 } from 'lucide-react'
import type { Revision } from '../../core/model.ts'
import { Button, Tool } from '../ui/index.tsx'
import { NoteField } from './NoteField.tsx'
import { labelOf } from './note.ts'
import type { Batch } from './useBatch.ts'
import './Remark.css'

type Props = { view: Revision; batch: Batch }

function pageName(view: Revision, path: string) {
  return view.views.find((entry) => entry.path === path)?.title ?? path.split('/').at(-1)
}

export function Staged({ view, batch }: Props) {
  if (!batch.staged.length) return null
  return (
    <section className="staged" aria-label="暂存标注">
      <h3>
        暂存 · {batch.staged.length} <small>仅此页面可见</small>
      </h3>
      {batch.staged.map((note, i) => (
        <div className="draft-note" key={i}>
          <div className="between">
            <small className="truncate" title={note.target}>
              {[note.target ? pageName(view, note.target) : '整个版本', labelOf(note.positions ?? [])]
                .filter(Boolean)
                .join(' · ')}
            </small>
            <Tool label={`删除暂存标注 ${i + 1}`} disabled={batch.save.locked} onClick={() => batch.edit(i)}>
              <Trash2 />
            </Tool>
          </div>
          {note.positions?.map(
            (p, j) =>
              'quote' in p && p.type !== 'element' && p.quote && <blockquote key={j}>{p.quote}</blockquote>,
          )}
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

/** A file or version remark is one more note in the same submission. */
export function Remark({ view, file, batch }: Props & { file?: string }) {
  const { remark, save } = batch
  const target = remark?.message.trim() ? remark.target : file
  const about = target ? pageName(view, target) : `整个版本 ${view.ref.split('/')[1]}`
  const complete = () => batch.submit()
  return (
    <form
      className="remark"
      onSubmit={(e) => {
        e.preventDefault()
        if (remark) batch.stage(remark)
      }}
    >
      <NoteField
        save={save}
        onComplete={complete}
        value={remark?.message ?? ''}
        onText={(message) => batch.setRemark(message ? { message, target } : undefined)}
        aria-label="直接写一条"
        aria-describedby="remark-about"
        placeholder="写下意见…"
        rows={1}
      />
      {save.warning && <p role="alert">{save.warning}</p>}
      <div className="between">
        <small className="truncate" id="remark-about" title={about}>
          关于 {about}
        </small>
        <div className="actions">
          {save.retry ? (
            <Button disabled={save.isPending} onClick={save.cancel}>
              取消
            </Button>
          ) : (
            remark && (
              <Button
                type="submit"
                disabled={save.locked || !remark.message.trim()}
                aria-description="暂存这条，继续标注"
              >
                标注 <CornerDownLeft />
              </Button>
            )
          )}
          <Button
            className="primary"
            disabled={save.isPending || batch.invalid || !batch.notes.length}
            aria-keyshortcuts="Control+Enter Meta+Enter"
            onClick={complete}
          >
            {batch.submitLabel}
            {batch.notes.length > 0 && (
              <span key={batch.notes.length} className="note-count">
                {batch.notes.length}
              </span>
            )}
          </Button>
        </div>
      </div>
    </form>
  )
}
