import type { Root } from 'hast'
import { ChevronDown, ListTree } from 'lucide-react'
import { memo, use, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import slug from 'rehype-slug'
import gfm from 'remark-gfm'
import math from 'remark-math'
import { visit } from 'unist-util-visit'
import type { FileEntry } from '../../core/model.ts'
import { contentUrl } from '../client.ts'
import { Picker, PickerItem, scrollBehavior } from '../ui/index.tsx'
import { space } from '../ui/tokens.ts'
import { useCodeColors } from './useCodeColors.ts'

// Source lines come from the syntax tree, never from a search through the rendered string.
function sourceBlocks() {
  return (tree: Root) =>
    visit(tree, 'element', (node) => {
      if (node.position && /^(h[1-6]|p|pre|li|th|td)$/.test(node.tagName)) {
        node.properties['data-block'] = node.position.start.line
        node.properties['data-end'] = node.position.end.line
      }
    })
}

function Diagram({ code }: { code: string }) {
  const [url, set] = useState('')
  useLayoutEffect(() => {
    let live = true
    import('beautiful-mermaid')
      .then(({ renderMermaidSVGAsync }) =>
        renderMermaidSVGAsync(code, { bg: '#ffffff', fg: '#232324', accent: '#90392d' }),
      )
      .then((svg) => {
        if (live) set(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`)
      })
      .catch(() => {
        if (live) set('error')
      })
    return () => {
      live = false
    }
  }, [code])
  if (url === 'error') return <code>{code}</code>
  return (
    <>
      {url && <img src={url} alt="Mermaid" />}
      <details>
        <summary>Mermaid 源码</summary>
        <code>{code}</code>
      </details>
    </>
  )
}

let katex: Promise<typeof import('katex')> | undefined
// Text offsets count the rendered formula, so the document waits for it instead of filling it in later.
function Formula({ code, display }: { code: string; display: boolean }) {
  katex ??= import('katex')
  const html = use(katex).default.renderToString(code, {
    displayMode: display,
    output: 'mathml',
    throwOnError: false,
  })
  // The TeX annotation is invisible but would double every quotation.
  return (
    <span
      className="math"
      dangerouslySetInnerHTML={{ __html: html.replace(/<annotation[\s\S]*?<\/annotation>/, '') }}
    />
  )
}

function Code({ className, text }: { className: string; text: string }) {
  const node = useRef<HTMLElement>(null)
  useCodeColors(node, text, /language-(\S+)/.exec(className)?.[1])
  return (
    <code ref={node} className={className}>
      {text}
    </code>
  )
}

// Show front matter as the code it is. Both fences stay on their own lines, so line numbers hold.
const fenced = (text: string) => text.replace(/^---[ \t]*(\r?\n[\s\S]*?\r?\n)---[ \t]*(?=\r?\n|$)/, '```yaml$1```')

type Props = {
  text: string
  /** Where this delivery's files are served. */
  content: string
  assets?: FileEntry[]
  file: string
  onFile: (path: string, place?: { hash?: string }) => void
  hash?: string
}

export default memo(function Document({ text, content, assets, file, onFile, hash }: Props) {
  const prose = useRef<HTMLElement>(null)
  const [headings, set] = useState<HTMLElement[]>([])
  const stamps = useMemo(() => assets && new Map(assets.map((f) => [f.path, f.oid])), [assets])
  const url = new URL(contentUrl({ content }, file), location.origin)
  function navigate(key: string) {
    const node = prose.current?.querySelector(`#${CSS.escape(`md-${key}`)}`)
    node?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' })
  }
  useLayoutEffect(() => {
    set([...prose.current!.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')])
  }, [text])
  useLayoutEffect(() => {
    if (hash) navigate(hash)
  }, [hash])
  function local(src: string) {
    try {
      const to = new URL(src, url)
      if (to.origin === url.origin && to.pathname.startsWith(content))
        return {
          url: to,
          path: decodeURIComponent(to.pathname.slice(content.length)),
          hash: decodeURIComponent(to.hash.slice(1)),
        }
    } catch {}
    return undefined
  }
  return (
    <>
      {headings.length > 0 && (
        <div className="outline">
          <Picker
            label="目录"
            value={String(headings.length)}
            className="toc"
            trigger={
              <>
                <ListTree />
                目录 <small>{headings.length}</small>
                <ChevronDown />
              </>
            }
          >
            {headings.map((h) => (
              <PickerItem
                className="option"
                key={h.id}
                style={{ paddingLeft: space(10) + (Number(h.tagName[1]) - 1) * space(12) }}
                onClick={() => h.scrollIntoView({ behavior: scrollBehavior(), block: 'start' })}
              >
                <span className="truncate">{h.textContent}</span>
              </PickerItem>
            ))}
          </Picker>
        </div>
      )}
      <article ref={prose} className="prose">
        <Markdown
          remarkPlugins={[gfm, math]}
          rehypePlugins={[[slug, { prefix: 'md-' }], sourceBlocks]}
          components={{
            img({ src, alt, title }) {
              const target = typeof src === 'string' && local(src)
              if (!target) return <span>{alt}</span>
              const stamp = stamps?.get(target.path)
              if (stamp) target.url.searchParams.set('v', stamp)
              return <img loading="lazy" src={target.url.href} alt={alt ?? ''} title={title} />
            },
            a({ href = '', children }) {
              const target = href && local(href)
              if (target)
                return (
                  <a
                    href={target.url.href}
                    onClick={(event) => {
                      event.preventDefault()
                      if (target.path === file) navigate(target.hash)
                      else onFile(target.path, { hash: target.hash })
                    }}
                  >
                    {children}
                  </a>
                )
              return /^https?:\/\//i.test(href) ? (
                <a href={href} target="_blank" rel="noreferrer">
                  {children}
                </a>
              ) : (
                <span>{children}</span>
              )
            },
            code({ className = '', children }) {
              const code = String(children ?? '')
              if (className.includes('language-mermaid')) return <Diagram code={code} />
              if (className.includes('language-math'))
                return <Formula display={className.includes('math-display')} code={code} />
              return <Code className={className} text={code} />
            },
            table({ children }) {
              return (
                // biome-ignore lint/a11y/noNoninteractiveTabindex: a wide table scrolls, so it needs keyboard focus
                <div className="md-table" tabIndex={0}>
                  <table>{children}</table>
                </div>
              )
            },
          }}
        >
          {fenced(text)}
        </Markdown>
      </article>
    </>
  )
})
