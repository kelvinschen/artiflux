import { getFiletypeFromFileName, getSharedHighlighter, registerCustomTheme } from '@pierre/diffs'

export const theme = 'artiflux'

const color = (name: string, scope: string[]) => ({ scope, settings: { foreground: `var(--code-${name})` } })

registerCustomTheme(theme, async () => ({
  name: theme,
  type: 'light',
  colors: {
    'editor.foreground': '#232324',
    'editor.background': '#ffffff',
    'gitDecoration.addedResourceForeground': '#1a7f37',
    'gitDecoration.deletedResourceForeground': '#d1242f',
    'gitDecoration.modifiedResourceForeground': '#9a6700',
  },
  tokenColors: [
    color('keyword', ['keyword', 'storage', 'entity.name.tag', 'markup.heading', 'entity.name.section']),
    color('string', ['string', 'markup.inline.raw', 'markup.fenced_code.block']),
    color('number', ['constant', 'support.constant', 'keyword.other.unit']),
    color('name', ['entity.name.function', 'support.function', 'markup.underline.link']),
    color('type', ['entity.name.type', 'support.type', 'support.class', 'entity.other.attribute-name']),
    color('quiet', ['comment', 'punctuation.definition.comment', 'keyword.operator']),
    // Names a file gives to its own data read as plain text.
    { scope: ['support.type.property-name', 'support.type.vendored'], settings: { foreground: '#232324' } },
  ],
}))

const kinds = new Map(
  ['keyword', 'string', 'number', 'name', 'type', 'quiet'].map((name) => {
    const highlight = new Highlight()
    // A selection shows over the colors of the code.
    highlight.priority = -1
    CSS.highlights.set(`code-${name}`, highlight)
    return [`var(--code-${name})`, highlight]
  }),
)

/**
 * Color the code inside a node, and return what removes the colors.
 * `name` is a file name, or the language of a fenced block.
 */
export async function colorize(node: Element, name: string) {
  const known = getFiletypeFromFileName(name)
  const lang = known === 'text' ? name : known
  const highlighter = await getSharedHighlighter({ themes: [theme], langs: [lang] })
  const { tokens } = highlighter.codeToTokens(node.textContent, { lang, theme, tokenizeMaxLineLength: 2000 })
  const texts = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
  const colored: [Highlight, StaticRange][] = []
  let text = texts.nextNode() as Text | null
  let start = 0
  for (const { offset, content, color } of tokens.flat()) {
    const kind = kinds.get(color ?? '')
    if (!kind) continue
    while (text && offset >= start + text.length) {
      start += text.length
      text = texts.nextNode() as Text | null
    }
    if (!text) break
    const at = offset - start
    const range = new StaticRange({
      startContainer: text,
      startOffset: at,
      endContainer: text,
      endOffset: at + content.length,
    })
    kind.add(range)
    colored.push([kind, range])
  }
  return () => {
    for (const [kind, range] of colored) kind.delete(range)
  }
}
