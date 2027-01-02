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
