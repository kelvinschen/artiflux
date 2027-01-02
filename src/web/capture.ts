import { intersects } from '../core/geometry.ts'
import type { HostMessage } from './messages.ts'

export type Still = HTMLImageElement | HTMLVideoElement

/** Intrinsic size. Zero until the file has loaded. */
export function pixels(image: Still) {
  return image instanceof HTMLVideoElement
    ? { width: image.videoWidth, height: image.videoHeight }
    : { width: image.naturalWidth, height: image.naturalHeight }
}

type Shot = { rect: DOMRect; highlight?: { target: DOMRect | DOMPoint; ink: string } }

const margin = 16

/** Keep the nearest group with rendered neighbours, including any overhang of the target. */
function surroundings(el: Element, box: DOMRect) {
  const range = document.createRange()
  for (let node = el; node.parentElement && node.parentElement !== document.body; node = node.parentElement) {
    const parent = node.parentElement
    const r = parent.getBoundingClientRect()
    if (Math.max(r.left, box.left) >= Math.min(r.right, box.right)) continue
    if (Math.max(r.top, box.top) >= Math.min(r.bottom, box.bottom)) continue
    for (const peer of parent.childNodes) {
      if (peer === node) continue
      range.selectNode(peer)
      const { width, height } = range.getBoundingClientRect()
      if (!width || !height) continue
      const left = Math.min(r.left, box.left)
      const top = Math.min(r.top, box.top)
      return new DOMRect(left, top, Math.max(r.right, box.right) - left, Math.max(r.bottom, box.bottom) - top)
    }
  }
  return box
}

/** Center the group when it fits. Otherwise slide the crop toward the selected element. */
function offset(start: number, end: number, focus: number, size: number) {
  if (end - start + 2 * margin <= size) return (start + end - size) / 2
  return Math.max(start - margin, Math.min(focus - size / 2, end + margin - size))
}

export function elementShot(el: Element, box: DOMRect, x: number, y: number, ink: string): Shot {
  const maxWidth = Math.min(innerWidth, 1280)
  const maxHeight = Math.min(innerHeight, 400)
  const large = box.width + 10 > maxWidth || box.height + 10 > maxHeight
  const frame = large ? box : surroundings(el, box)
  const w = Math.min(maxWidth, large ? 640 : Math.max(512, frame.width + 2 * margin))
  const h = large ? maxHeight : Math.min(maxHeight, Math.max(128, frame.height + 2 * margin))
  const left = large ? x - w / 2 : offset(frame.left, frame.right, box.x + box.width / 2, w)
  const top = large ? y - h / 2 : offset(frame.top, frame.bottom, box.y + box.height / 2, h)
  const rect = new DOMRect(
    Math.max(0, Math.min(innerWidth - w, left)),
    Math.max(0, Math.min(innerHeight - h, top)),
    w,
    h,
  )
  return { rect, highlight: { target: large ? new DOMPoint(x, y) : box, ink } }
}

/** Crop in source coordinates, then mark only the optional point or element. */
export function cropImage(image: Still, { rect: box, highlight }: Shot, ratio = 2) {
  const canvas = document.createElement('canvas')
  const scale = Math.min(ratio, 1600 / Math.max(box.width, box.height))
  canvas.width = Math.max(1, Math.round(box.width * scale))
  canvas.height = Math.max(1, Math.round(box.height * scale))
  // Place the whole image. A source rectangle is wrong for an SVG that only has a viewBox.
  const { width, height } = pixels(image)
  const ctx = canvas.getContext('2d')!
  ctx.scale(scale, scale)
  ctx.translate(-box.x, -box.y)
  ctx.drawImage(image, 0, 0, width, height)
  if (highlight) {
    const { target, ink } = highlight
    const { x, y } = target
    if (target instanceof DOMPoint) ctx.arc(x, y, 10, 0, 2 * Math.PI)
    else ctx.roundRect(x - 3, y - 3, target.width + 6, target.height + 6, 6)
    ctx.strokeStyle = 'white'
    ctx.lineWidth = 5
    ctx.stroke()
    ctx.strokeStyle = ink
    ctx.lineWidth = 2.5
    ctx.stroke()
  }
  return canvas.toDataURL()
}

async function asset(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(3500) })
  if (!response.ok) throw Error('Missing asset')
  return response.blob()
}

// Preserve DOM stacking and clipping by replacing each intersecting opaque frame in place.
async function frameImage(node: HTMLIFrameElement, clone: Element, box: DOMRect) {
  const bounds = node.getBoundingClientRect()
  const left = Math.max(bounds.left, box.left)
  const top = Math.max(bounds.top, box.top)
  const width = Math.min(bounds.right, box.right) - left
  const height = Math.min(bounds.bottom, box.bottom) - top
  if (width <= 0 || height <= 0) return
  const scale = bounds.width / node.clientWidth
  const rect = {
    x: (left - bounds.x) / scale,
    y: (top - bounds.y) / scale,
    width: width / scale,
    height: height / scale,
  }
  const { port1, port2 } = new MessageChannel()
  const reply = new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('No frame image')), 4000)
    port1.onmessage = ({ data }) => {
      clearTimeout(timer)
      if (typeof data === 'string' && data.startsWith('data:image/png;base64,')) resolve(data)
      else reject(Error('Invalid frame image'))
    }
  })
  node.contentWindow!.postMessage({ type: 'artiflux:capture', rect } satisfies HostMessage, '*', [port2])
  const image = clone.ownerDocument.createElement('img')
  image.src = await reply.finally(() => port1.close())
  image.style.cssText = `position:absolute;left:${rect.x}px;top:${node.offsetTop + rect.y}px;width:${rect.width}px;height:${rect.height}px`
  clone.replaceWith(image)
}

// Redraw once, with local stylesheets/images and the current form controls.
export async function capture(shot: Shot, board?: HTMLElement) {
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
    // Page rules such as svg { position: absolute } must not move the SVG used to redraw it.
    const rules = css.replace(pattern, () => urls[next++]).replace(/:root\b/g, 'html')
    style.textContent = `@scope (:root > foreignObject) { ${rules} }`
    clone.replaceWith(style)
  }
  const originals = document.documentElement.querySelectorAll('*')
  const clones = copy.querySelectorAll('*')
  const pending = Array.from(originals, async (el, i) => {
    const clone = clones[i]
    if (board) {
      if (el === board) {
        const r = board.getBoundingClientRect()
        const root = clone as HTMLElement
        root.style.cssText = `position:absolute;left:${r.x}px;top:${r.y}px;width:${r.width}px;height:${r.height}px`
        copy.querySelector('body')!.replaceChildren(root)
      }
      if (!copy.contains(clone) || (!board.contains(el) && !document.head.contains(el))) return
      if (el.classList.contains('canvas-node') && !intersects(shot.rect, el.getBoundingClientRect())) {
        clone.remove()
        return
      }
      if (el instanceof HTMLIFrameElement) return frameImage(el, clone, shot.rect)
      if (el instanceof HTMLVideoElement && intersects(shot.rect, el.getBoundingClientRect())) {
        if (!el.videoWidth || el.readyState < 2) throw Error('No video frame')
        const frame = doc.createElement('img')
        frame.src = cropImage(el, { rect: new DOMRect(0, 0, el.videoWidth, el.videoHeight) }, 1)
        clone.replaceWith(frame)
        return
      }
      if (el instanceof HTMLElement && el.style.backgroundImage.startsWith('url("')) {
        const src = await image(el.style.backgroundImage.slice(5, -2))
        ;(clone as HTMLElement).style.backgroundImage = `url("${src}")`
      }
    }
    if (el.shadowRoot) throw Error('Shadow content cannot be redrawn')
    if (el instanceof HTMLStyleElement || (el instanceof HTMLLinkElement && el.relList.contains('stylesheet'))) {
      if (el.sheet?.disabled) clone.remove()
      else return sheet(el, clone)
    }
    if (el instanceof HTMLImageElement && clone instanceof HTMLImageElement) {
      const url = el.currentSrc || el.src
      clone.removeAttribute('srcset')
      clone.loading = 'eager'
      const r = el.getBoundingClientRect()
      if (r.right < 0 || r.bottom < 0 || r.x > innerWidth || r.y > innerHeight) {
        clone.removeAttribute('src')
        Object.assign(clone.style, { width: `${r.width}px`, height: `${r.height}px` })
      } else if (url) clone.src = await image(url)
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
      img.className = el.className
      img.id = el.id
      img.style.cssText = el.style.cssText
      // The drawing buffer can be much larger than the displayed chart.
      const { width, height } = getComputedStyle(el)
      Object.assign(img.style, { width, height })
      clone.replaceWith(img)
    }
    if (el !== document.scrollingElement && (el.scrollLeft || el.scrollTop))
      for (const child of clone.children)
        if (child instanceof HTMLElement || child instanceof SVGElement)
          child.style.translate = `${-el.scrollLeft}px ${-el.scrollTop}px`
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
  if (board)
    for (const el of copy.querySelectorAll('.pin,.image-ink,.margin-ink,.line-ink,.time-ink,.time-handle'))
      el.remove()
  const reset = doc.createElement('style')
  reset.textContent =
    '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}'
  copy.querySelector('head')!.append(reset)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject width="100%" height="100%">${new XMLSerializer().serializeToString(copy)}</foreignObject></svg>`
  const rendered = new Image()
  rendered.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  await rendered.decode()
  return cropImage(rendered, shot)
}
