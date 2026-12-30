import './Brand.css'

export function Brand() {
  return (
    <a className="brand" href="/" aria-label="Artiflux 最近交付">
      <svg viewBox="0 0 28 28" aria-hidden="true">
        <path d="M1 24 11.85 4h5.68L6.68 24ZM10 24 18.6 8.15 21.45 13.4 15.68 24ZM19 24l4.14-7.65L27.3 24Z" />
      </svg>
      <span>Artiflux</span>
    </a>
  )
}
