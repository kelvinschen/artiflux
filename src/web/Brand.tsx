import './Brand.css'

export function Brand() {
  return (
    <a className="brand" href="/" aria-label="Artiflux 最近交付">
      <img src="/brand/logo.svg" width="22" height="22" alt="" />
      <img className="wordmark" src="/brand/wordmark.svg" width="70" height="14" alt="Artiflux" />
    </a>
  )
}
