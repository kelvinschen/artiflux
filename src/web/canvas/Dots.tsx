import { type RefObject, useId } from 'react'
import type { Camera } from './geometry.ts'

export function placeDots(svg: SVGSVGElement, { x, y, scale }: Camera) {
  // Subdivide each tile before the zoom doubles, keeping the first dot at the world origin.
  const unit = scale / 2 ** Math.floor(Math.log2(scale))
  const step = 16 * unit
  svg.style.setProperty(
    '--tile',
    `translate(${(x % step) - step / 4}px,${(y % step) - step / 4}px) scale(${unit})`,
  )
  svg.style.setProperty('--unit', String(unit))
}

export function Dots({ ref }: { ref: RefObject<SVGSVGElement | null> }) {
  const id = useId()
  return (
    <svg className="canvas-dots" ref={ref} aria-hidden>
      <defs>
        <pattern id={id} width="16" height="16" patternUnits="userSpaceOnUse">
          <circle cx="4" cy="4" />
          <g>
            <circle cx="12" cy="4" />
            <circle cx="4" cy="12" />
            <circle cx="12" cy="12" />
          </g>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  )
}
