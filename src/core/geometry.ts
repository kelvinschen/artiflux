export type Point = { x: number; y: number }
export type Rect = Point & { width: number; height: number }

export function intersects(a: Rect, b: Rect) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}
