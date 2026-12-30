import { type RefObject, useLayoutEffect } from 'react'

/** Coloring blocks the window, for about a quarter of a second at this size. */
const limit = 300_000

/**
 * Color code after it is on screen, without touching its nodes, because notes hold on to them.
 * `name` is a file name, or the language of a fenced block.
 */
export function useCodeColors(code: RefObject<Element | null>, text: string, name?: string) {
  useLayoutEffect(() => {
    if (!name || text.length > limit) return
    let live = true
    let clear: (() => void) | undefined
    import('./highlight.ts')
      .then(({ colorize }) => (live ? colorize(code.current!, name) : undefined))
      .then((undo) => {
        if (live) clear = undo
        else undo?.()
      })
      // Code in an unknown language stays plain.
      .catch(() => {})
    return () => {
      live = false
      clear?.()
    }
  }, [text, name])
}
