import type { Point, Rect } from '../../core/geometry.ts'

export type Camera = Point & { scale: number }
export type Viewport = { box: Rect; limit: number } | { center: Point; scale: number }
export const maxScale = 8

export function bounds(boxes: Rect[]): Rect {
  if (!boxes.length) return { x: 0, y: 0, width: 1, height: 1 }
  const x = Math.min(...boxes.map((b) => b.x))
  const y = Math.min(...boxes.map((b) => b.y))
  return {
    x,
    y,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - y,
  }
}

export function fit(view: HTMLElement, box: Rect, limit = 1): Camera {
  const width = Math.max(1, view.clientWidth - Math.min(64, view.clientWidth * 0.08))
  const height = Math.max(1, view.clientHeight - 112)
  const scale = Math.min(limit, width / box.width, height / box.height)
  return {
    x: view.clientWidth / 2 - (box.x + box.width / 2) * scale,
    y: (view.clientHeight - 48) / 2 - (box.y + box.height / 2) * scale,
    scale,
  }
}

export function zoom(at: Point, camera: Camera, factor: number): Camera {
  const scale = Math.min(maxScale, Math.max(Math.min(0.04, camera.scale), camera.scale * factor))
  return {
    x: at.x - ((at.x - camera.x) * scale) / camera.scale,
    y: at.y - ((at.y - camera.y) * scale) / camera.scale,
    scale,
  }
}
