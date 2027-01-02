import type { Root } from 'hast'
import { ChevronDown, ListTree } from 'lucide-react'
import { memo, use, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import slug from 'rehype-slug'
import gfm from 'remark-gfm'
import math from 'remark-math'
import { visit } from 'unist-util-visit'
import { format, type Revision } from '../../core/model.ts'
import { contentUrl, localFile } from '../../core/refs.ts'
import { Picker, PickerItem, scrollBehavior } from '../ui/index.tsx'
import { space } from '../ui/tokens.ts'
import type { OpenFile } from '../useDelivery.ts'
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
  return url ? <img src={url} alt="Mermaid" /> : null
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
  view: Revision
  file: string
  onFile: OpenFile
  hash?: string
  embedded?: boolean
}

export default memo(function Document({ text, view, file, onFile, hash, embedded }: Props) {
  const { content, files, ref } = view
  const prose = useRef<HTMLElement>(null)
  const [headings, set] = useState<HTMLElement[]>([])
  const open = useRef(onFile)
  useLayoutEffect(() => {
    open.current = onFile
  }, [onFile])
  function navigate(key: string) {
    const node = prose.current?.querySelector(`#${CSS.escape(`md-${key}`)}`)
    node?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' })
  }
  useLayoutEffect(() => {
    set([...prose.current!.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')])
  }, [text, content, file, files, ref])
  useLayoutEffect(() => {
    if (hash) navigate(hash)
  }, [hash])
  // Navigation and sidebar updates must not remount images, diagrams or live selections.
  const body = useMemo(() => {
    const url = new URL(contentUrl({ content }, file), location.origin)
    const local = (src: string) => localFile(content, src, url)
    return (
      <Markdown
        remarkPlugins={[gfm, math]}
        rehypePlugins={[[slug, { prefix: 'md-' }], sourceBlocks]}
        components={{
          img({ node, src, alt, title }) {
            const target = typeof src === 'string' && src && local(src)
            const asset = target && files.find((f) => f.path === target.path)
            if (!asset) return <span>{alt}</span>
            if (ref.startsWith('draft:')) target.url.searchParams.set('v', asset.oid)
            return (
              <img
                loading="lazy"
                src={target.url.href}
                alt={alt ?? ''}
                title={title}
                data-image={asset.path}
                data-image-line={node?.position?.start.line}
                data-column={node?.position?.start.column}
                data-end={node?.position?.end.line}
              />
            )
          },
          a({ href = '', children }) {
            const target = href && local(href)
            if (target)
              return (
                <a
                  href={target.url.href}
                  onClick={(event) => {
                    event.preventDefault()
                    if (target.path === file && (href.startsWith('#') || format(file) !== 'canvas'))
                      navigate(target.hash)
                    else open.current(target.path, { hash: target.hash, search: target.search })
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
    )
  }, [text, content, file, files, ref])
  return (
    <>
      {!embedded && headings.length > 0 && (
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
        {body}
      </article>
    </>
  )
})
