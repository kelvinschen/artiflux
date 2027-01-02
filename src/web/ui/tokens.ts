const root = getComputedStyle(document.documentElement)
export const token = (name: string) => root.getPropertyValue(name).trim()
const density = Number(token('--density'))

export const space = (px: number) => px * density
export const surfaceRadius = Number.parseFloat(token('--radius-surface'))
export const dockIdleMs = 3500

// CSS minification can change ms to s. Motion always uses seconds.
function seconds(name: string) {
  const time = token(name)
  return Number.parseFloat(time) / (time.endsWith('ms') ? 1000 : 1)
}

const ease = token('--curve').split(',').map(Number) as [number, number, number, number]
export const quick = { duration: seconds('--quick'), ease }
export const expand = { duration: seconds('--expand'), ease }
export const collapse = { duration: seconds('--collapse'), ease }
export const pop = { type: 'spring', duration: seconds('--glide'), bounce: Number(token('--bounce')) } as const
export const stagger = seconds('--stagger')
export const hold = seconds('--hold')
