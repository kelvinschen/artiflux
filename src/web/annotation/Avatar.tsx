const patterns = [
  ['M3 1h2v1H3zM2 2h1v1H2zM5 2h1v1H5zM1 3h1v2H1zM6 3h1v2H6zM2 5h1v1H2zM5 5h1v1H5zM3 6h2v1H3z', 'M3 3h2v2H3z'],
  ['M1 1h4v4H1zM2 2v2h2V2z', 'M5 3h2v4H3V5h1v1h2V4H5z'],
  ['M1 5h1V4h1V3h1V2h1V1h2v2H6v1H5v1H4v1H3v1H1z', 'M1 1h2v1H2v1H1zM7 7H5V6h1V5h1z'],
  ['M1 1h2v2H1zM3 3h2v2H3zM1 5h2v2H1zM5 1h2v2H5zM5 5h2v2H5z', 'M3 1h2v2H3zM1 3h2v2H1zM5 3h2v2H5zM3 5h2v2H3z'],
  ['M1 3h1V2h1V1h4v2H4v1H3v1H1z', 'M7 5H6v1H5v1H1V5h3V4h1V3h2z'],
  ['M1 1h2v4h4v2H1z', 'M4 1h3v3H4z'],
  ['M3 1h2v1h1v1h1v2H5V3H3v2H1V3h1V2h1z', 'M2 5h1V4h2v1h1v1H5v1H3V6H2z'],
  ['M4 2h2v1h1v1H5V3H4zM1 4h2v1h1v1H2V5H1zM3 6h2v1H3z', 'M3 1h2v1H4v1H3v1H1V3h1V2h1zM5 4h2v1H6v1H4V5h1z'],
]

const colors = [
  ['#d76840', '#fcaf55'],
  ['#247f91', '#58cabb'],
  ['#c14b78', '#f695a5'],
  ['#5f70bc', '#8bade9'],
  ['#a0528b', '#ec98cc'],
  ['#32866d', '#91c365'],
  ['#8257c5', '#bb94e7'],
  ['#426ac6', '#68b6e7'],
  ['#b17228', '#e9b750'],
]

export function Avatar({ author }: { author: string }) {
  let seed = 0
  for (const c of author) seed = (seed * 131 + c.codePointAt(0)!) >>> 0
  const hash = (seed ^ (seed >>> 16)) >>> 0
  const [base, accent] = colors[hash % colors.length]
  const [shape, detail] = patterns[hash % patterns.length]
  return (
    <svg aria-hidden="true" className="avatar" viewBox="0 0 8 8" fill={base} shapeRendering="crispEdges">
      <rect width="8" height="8" opacity=".12" />
      <path d={shape} />
      <path d={detail} fill={accent} />
    </svg>
  )
}
