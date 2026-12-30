import { MessageSquare } from 'lucide-react'
import * as m from 'motion/react-m'
import { useRef } from 'react'
import { Tool } from '../ui/index.tsx'
import type { Note } from './note.ts'
import './Bubble.css'

/** The one sign for open notes, whether for a file, a folder or everything. */
export function Bubble({
  notes = [],
  path,
  onDiscuss,
}: {
  notes?: Note[]
  path?: string
  /** Show what was said about it. */
  onDiscuss?: (path: string) => void
}) {
  const { length } = notes
  const first = useRef(length)
  if (path && !length) return null
  const bubble = (
    <m.small
      key={length}
      className="bubble"
      // Only a count that changes under the reader pops.
      initial={length !== first.current && { scale: 0.4 }}
      animate={{ scale: 1 }}
      transition={{ type: 'spring', duration: 0.5, bounce: 0.55 }}
    >
      <MessageSquare />
      {length > 0 && (
        <span>
          {length}
          <span className="sr"> 条未解决</span>
        </span>
      )}
    </m.small>
  )
  if (!path || !onDiscuss) return bubble
  return (
    <Tool
      className="talk"
      label={`查看 ${path} 的 ${length} 条未解决标注`}
      hint={
        <>
          {notes.slice(0, 3).map((n) => (
            <span className="truncate" key={n.id}>
              {n.text}
            </span>
          ))}
          {length > 3 && <span>还有 {length - 3} 条</span>}
        </>
      }
      onClick={() => onDiscuss(path)}
    >
      {bubble}
    </Tool>
  )
}
