export type Still = HTMLImageElement | HTMLVideoElement

/** Intrinsic size. Zero until the file has loaded. */
export function pixels(image: Still) {
  return image instanceof HTMLVideoElement
    ? { width: image.videoWidth, height: image.videoHeight }
    : { width: image.naturalWidth, height: image.naturalHeight }
}

/** Produce a bounded PNG of the selected pixels. SVG can use its intrinsic resolution. */
export function cropImage(image: Still, box: DOMRect, ratio = 2) {
  const canvas = document.createElement('canvas')
  const scale = Math.min(ratio, 1600 / Math.max(box.width, box.height))
  canvas.width = Math.max(1, Math.round(box.width * scale))
  canvas.height = Math.max(1, Math.round(box.height * scale))
  // Place the whole image. A source rectangle is wrong for an SVG that only has a viewBox.
  const { width, height } = pixels(image)
  canvas.getContext('2d')!.drawImage(image, -box.x * scale, -box.y * scale, width * scale, height * scale)
  return canvas.toDataURL()
}

async function asset(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(3500) })
  if (!response.ok) throw Error('Missing asset')
  return response.blob()
}

// Redraw once, with local stylesheets/images and the current form controls.
export async function capture(box: DOMRect) {
  const doc = document.implementation.createHTMLDocument()
  const copy = doc.importNode(document.documentElement, true)
  const cache = new Map<string, Promise<string>>()
  function image(url: string) {
    if (url.startsWith('data:')) return Promise.resolve(url)
    if (!cache.has(url))
      cache.set(
        url,
        asset(url).then(
          (blob) =>
            new Promise<string>((resolve, reject) => {
              const reader = new FileReader()
              reader.onload = () => resolve(String(reader.result))
              reader.onerror = reject
              reader.readAsDataURL(blob)
            }),
        ),
      )
    return cache.get(url)!
  }
  async function sheet(node: HTMLStyleElement | HTMLLinkElement, clone: Element) {
    const base = node instanceof HTMLLinkElement ? node.href : document.baseURI
    // Scripts can add rules that never appear in the element's text.
    const css =
      node instanceof HTMLLinkElement
        ? await (await asset(node.href)).text()
        : Array.from(node.sheet?.cssRules ?? [], (rule) => rule.cssText).join('\n')
    const pattern = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi
    const urls = await Promise.all(
      [...css.matchAll(pattern)].map(async ([raw, a, b, c]) => {
        const ref = (a ?? b ?? c).trim()
        if (!ref || ref.startsWith('#') || ref.startsWith('data:')) return raw
        return `url("${await image(new URL(ref, base).href)}")`
      }),
    )
    let next = 0
    const style = doc.createElement('style')
    style.media = node.media
    style.textContent = css.replace(pattern, () => urls[next++]).replace(/:root\b/g, 'html')
    clone.replaceWith(style)
  }
  const originals = document.documentElement.querySelectorAll('*')
  const clones = copy.querySelectorAll('*')
  const pending: Promise<void>[] = []
  originals.forEach((el, i) => {
    const clone = clones[i]
    if (el.shadowRoot) throw Error('Shadow content cannot be redrawn')
    if (el instanceof HTMLStyleElement || (el instanceof HTMLLinkElement && el.relList.contains('stylesheet'))) {
      if (el.sheet?.disabled) clone.remove()
      else pending.push(sheet(el, clone))
    }
    if (el instanceof HTMLImageElement && clone instanceof HTMLImageElement) {
      const url = el.currentSrc || el.src
      clone.removeAttribute('srcset')
      clone.loading = 'eager'
      const r = el.getBoundingClientRect()
      if (r.right < 0 || r.bottom < 0 || r.x > innerWidth || r.y > innerHeight) {
        clone.removeAttribute('src')
        Object.assign(clone.style, { width: `${r.width}px`, height: `${r.height}px` })
      } else if (url)
        pending.push(
          image(url).then((src) => {
            clone.src = src
          }),
        )
    }
    if (el instanceof HTMLInputElement) {
      if (el.type === 'password' || el.type === 'file') clone.removeAttribute('value')
      else clone.setAttribute('value', el.value)
      clone.toggleAttribute('checked', el.checked)
    }
    if (el instanceof HTMLTextAreaElement) clone.textContent = el.value
    if (el instanceof HTMLOptionElement) clone.toggleAttribute('selected', el.selected)
    if (el instanceof HTMLCanvasElement) {
      const img = doc.createElement('img')
      img.src = el.toDataURL()
      img.style.cssText = el.style.cssText
      img.className = el.className
      clone.replaceWith(img)
    }
    if (el.scrollLeft || el.scrollTop)
      for (const child of clone.children)
        if (child instanceof HTMLElement) child.style.translate = `${-el.scrollLeft}px ${-el.scrollTop}px`
  })
  const w = innerWidth,
    h = innerHeight
  Object.assign(copy.style, {
    position: 'relative',
    left: `${-scrollX}px`,
    top: `${-scrollY}px`,
    width: `${w}px`,
    minHeight: `${h}px`,
  })
  await Promise.all(pending)
  for (const el of copy.querySelectorAll(
    'script,meta,base,link,noscript,source,iframe,object,embed,[data-artiflux-overlay]',
  ))
    el.remove()
  const reset = doc.createElement('style')
  reset.textContent =
    '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}'
  copy.querySelector('head')!.append(reset)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject width="100%" height="100%">${new XMLSerializer().serializeToString(copy)}</foreignObject></svg>`
  const rendered = new Image()
  rendered.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  await rendered.decode()
  return cropImage(rendered, box)
}
