const root = getComputedStyle(document.documentElement)
const token = (name: string) => root.getPropertyValue(name).trim()
const density = Number(token('--density'))

export const space = (px: number) => px * density
