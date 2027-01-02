import { MessageSquare } from 'lucide-react'
import * as m from 'motion/react-m'
import { useRef } from 'react'
import { pop } from '../ui/tokens.ts'
import './Bubble.css'

export function Bubble({ length }: { length: number }) {
  const first = useRef(length)
  return (
    <m.small
      key={length}
      className="bubble"
      // Only a count that changes under the reader pops.
      initial={length !== first.current && { scale: 0.4 }}
      animate={{ scale: 1 }}
      transition={pop}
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
}
