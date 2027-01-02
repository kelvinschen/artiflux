import { type AnimationPlaybackControls, animate, mix } from 'motion'
import { type RefObject, useLayoutEffect, useRef, useState } from 'react'
import type { Point, Rect } from '../../core/geometry.ts'
import { expand } from '../ui/tokens.ts'
import { placeDots } from './Dots.tsx'
import { type Camera, fit, type Viewport, zoom } from './geometry.ts'

/** Keep viewport updates out of the node tree. Page instances and their layout stay put. */
export function useCamera(camera: RefObject<Viewport | undefined>, extent: Rect) {
  const view = useRef<HTMLDivElement>(null)
  const world = useRef<HTMLDivElement>(null)
  const dots = useRef<SVGSVGElement>(null)
  const [percent, setPercent] = useState(100)
  const animation = useRef<AnimationPlaybackControls>(undefined)
  const size = useRef({ width: 0, height: 0 })
  const visible = useRef<Camera>(undefined)
  function paint(at: Camera) {
    visible.current = at
    world.current!.style.transform = `translate(${at.x}px,${at.y}px) scale(${at.scale})`
    world.current!.style.setProperty('--scale', String(at.scale))
    placeDots(dots.current!, at)
  }
  // Remember the destination in canvas coordinates, even if the animation is interrupted.
  function restore(place: Viewport, smooth = true) {
    animation.current?.stop()
    const el = view.current!
    const { clientWidth: width, clientHeight: height } = el
    size.current = { width, height }
    camera.current = place
    const next =
      'box' in place
        ? fit(el, place.box, place.limit)
        : {
            x: width / 2 - place.center.x * place.scale,
            y: height / 2 - place.center.y * place.scale,
            scale: place.scale,
          }
    setPercent(Math.max(1, Math.round(next.scale * 100)))
    if (!smooth || !visible.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return paint(next)
    const between = mix(visible.current, next)
    animation.current = animate(0, 1, { ...expand, onUpdate: (t) => paint(between(t)) })
  }
  function frame(box: Rect = extent, limit = box === extent ? 1 : (visible.current?.scale ?? 1)) {
    const { x, y, width, height } = box
    restore({ box: { x, y, width, height }, limit })
  }
  function move({ x, y, scale }: Camera) {
    const el = view.current!
    const center = { x: (el.clientWidth / 2 - x) / scale, y: (el.clientHeight / 2 - y) / scale }
    restore({ center, scale }, false)
  }
  function pan(dx: number, dy: number) {
    const { x, y, scale } = visible.current!
    move({ x: x + dx, y: y + dy, scale })
  }
  function scale(factor: number, at?: Point) {
    const el = view.current!
    move(zoom(at ?? { x: el.clientWidth / 2, y: el.clientHeight / 2 }, visible.current!, factor))
  }
  useLayoutEffect(() => {
    const node = view.current!
    const observer = new ResizeObserver(() => {
      if (node.clientWidth === size.current.width && node.clientHeight === size.current.height) return
      if (camera.current) restore(camera.current, false)
    })
    observer.observe(node)
    return () => {
      observer.disconnect()
      animation.current?.stop()
      camera.current = undefined
    }
  }, [extent])
  return { view, world, dots, frame, pan, scale, restore, percent }
}
