/** 3.2 seconds read as 0:03.20. */
export function clock(seconds: number) {
  const hundredths = Math.round(seconds * 100)
  return `${Math.floor(hundredths / 6000)}:${((hundredths % 6000) / 100).toFixed(2).padStart(5, '0')}`
}

const shortDate = new Intl.DateTimeFormat('zh-CN', {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

export const when = (time: string) => shortDate.format(new Date(time))

export function format(file: string) {
  if (/\.html?$/i.test(file)) return 'html'
  if (/\.(md|markdown)$/i.test(file)) return 'markdown'
  if (/\.(png|webp|jpe?g|avif|gif|svg|ico|bmp)$/i.test(file)) return 'image'
  if (/\.(json|csv|tsv)$/i.test(file)) return 'data'
  if (/\.(mp4|webm|mov)$/i.test(file)) return 'video'
  if (/\.(mp3|wav|m4a|ogg|flac|aac)$/i.test(file)) return 'audio'
  if (/\.(pdf|zip|tar|gz|xls[x]?|doc[x]?|ppt[x]?|woff2?|otf|ttf|wasm|bin|7z|rar)$/i.test(file)) return 'binary'
  return 'text'
}

export function hasSource(file: string) {
  const kind = format(file)
  return !['binary', 'audio', 'video'].includes(kind) && (kind !== 'image' || /\.svg$/i.test(file))
}
