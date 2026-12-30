import type { CSSProperties } from 'react'
import { Button } from '../ui/index.tsx'
import type { Note } from './note.ts'

/** The number of a note, on the content it is about. */
export function Pin({
  note,
  at,
  style,
  onClick,
}: {
  note: Note
  at?: string
  style: CSSProperties
  onClick: () => void
}) {
  return (
    <Button
      className="pin"
      aria-label={`标注 ${note.number}${at ? ` · ${at}` : ''}`}
      style={style}
      onClick={onClick}
    >
      {note.number}
    </Button>
  )
}
