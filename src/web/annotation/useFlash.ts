import { useState } from 'react'

/** Point out a position for a moment. Showing one returns the clean-up for the effect that did. */
export function useFlash<T>() {
  const [flash, set] = useState<T>()
  function show(spot: T) {
    set(spot)
    const timer = setTimeout(() => set(undefined), 1800)
    return () => {
      clearTimeout(timer)
      set(undefined)
    }
  }
  return [flash, show] as const
}
