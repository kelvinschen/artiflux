import { createRoot } from 'react-dom/client'
import { useCallback, useState, useEffect, useLayoutEffect, useRef, useMemo, type MouseEvent } from 'react'
import { Tooltip } from '@base-ui/react/tooltip'
import { LazyMotion, MotionConfig, LayoutGroup, AnimatePresence, domMax, useReducedMotion } from 'motion/react'
import * as m from 'motion/react-m'
import { Check } from 'lucide-react'
import { themes, initialNotes, keys, files, type Item, type Theme, type ComparisonTheme, position } from './data'
import { LabBar, Header, FileRail, CompareHead, lab, fade } from './parts'
import { Specimen } from './specimen'
import { Notes, MarkTools, Composer, type Anchor } from './review'
import './base.css'

function skinFromURL(): Theme {
  if (document.documentElement.dataset.demo === 'light') return 'light'
  const key = (lab ? location.hash.slice(1) : document.documentElement.dataset.demo) as ComparisonTheme
  return keys.includes(key) ? key : 'studio'
}

type PreviewProps = {
  version: number
  file: number
  source: boolean
  marking?: boolean
  pick?: (a: Anchor) => void
  anchor?: Anchor
  target?: Item
  hover?: Item
  markers?: boolean
  items: Item[]
  focus: (n: Item) => void
}
function Preview({
  file,
  version,
  source,
  marking,
  pick,
  anchor,
  target,
  hover,
  markers,
  items,
  focus,
}: PreviewProps) {
  const root = useRef<HTMLDivElement>(null)
  const [pins, place] = useState<{ n: Item; left: number; top: number }[]>([])
  const reduced = useReducedMotion()
  const locate = useCallback(
    (key: string) => root.current?.querySelector<HTMLElement>(`[data-pick="${CSS.escape(key)}"]`),
    [],
  )
  useLayoutEffect(() => {
    const host = root.current
    if (!host || !markers) {
      place([])
      return
    }
    function measure() {
      if (!host) return
      const box = host.getBoundingClientRect()
      const coords = new Map<string, number>()
      place(
        items.flatMap((n) => {
          if (n.file !== file || n.version !== version || n.done) return []
          const row = locate(n.target)
          if (!row) return []
          const r = row.getBoundingClientRect()
          const count = coords.get(n.target) || 0
          coords.set(n.target, count + 1)
          return [
            {
              n,
              left: Math.min(box.width - 24, Math.max(4, r.left - box.left + host.scrollLeft - 9) + count * 22),
              top: Math.max(6, r.top - box.top + host.scrollTop - 6),
            },
          ]
        }),
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(host)
    if (host.firstElementChild) observer.observe(host.firstElementChild)
    document.fonts.ready.then(measure)
    return () => observer.disconnect()
  }, [items, file, source, version, markers, locate])
  useLayoutEffect(() => {
    if (!target || target.file !== file || target.version !== version) return
    const row = locate(target.target)
    if (!row || !root.current) return
    const host = root.current
    const box = host.getBoundingClientRect()
    const rect = row.getBoundingClientRect()
    if (rect.top < box.top + 20 || rect.bottom > box.bottom - 40) {
      host.scrollTo({
        top: host.scrollTop + rect.top - box.top - Math.max(18, (host.clientHeight - rect.height) * 0.43),
        behavior: reduced ? 'instant' : 'smooth',
      })
    }
    const anim = row.animate(
      [
        { outlineOffset: '1px', outlineColor: 'transparent' },
        { outlineOffset: '6px', outlineColor: 'var(--focus-ink)', offset: 0.17 },
        { outlineOffset: '6px', outlineColor: 'var(--focus-ink)', offset: 0.7 },
        { outlineOffset: '4px', outlineColor: 'transparent' },
      ],
      { duration: reduced ? 400 : 1500, easing: 'ease-out' },
    )
    row.classList.add('located')
    const done = () => row.classList.remove('located')
    anim.onfinish = done
    return () => {
      anim.cancel()
      done()
    }
  }, [target, version, file, source, reduced, locate])
  useEffect(() => {
    const key =
      anchor?.target || (!marking && hover?.version === version && hover.file === file ? hover.target : undefined)
    const elem = key && locate(key)
    if (!elem) return
    elem.classList.add('preview-highlight')
    return () => elem.classList.remove('preview-highlight')
  }, [anchor, hover, file, version, marking, locate])
  function choose(e: MouseEvent) {
    if (!marking || !pick) return
    const hit = e.target as HTMLElement
    if (hit.closest('.pin')) return
    e.preventDefault()
    e.stopPropagation()
    const el = hit.closest<HTMLElement>('[data-pick]') ?? hit.closest<HTMLElement>('.preview-page')
    if (!el) return
    const quote =
      el.dataset.quote ||
      (el.querySelector('code') ?? el).textContent?.replace(/\s+/g, ' ').trim().slice(0, 92) ||
      files[file].path
    const rect = el.getBoundingClientRect()
    const above = rect.height < 155 ? rect.top : e.clientY
    const below = rect.height < 155 ? rect.bottom : e.clientY
    pick({ x: e.clientX, y: e.clientY, above, below, target: el.dataset.pick ?? files[file].path, quote })
  }
  const code = source || file === 2
  return (
    <div
      className={`window ${marking ? 'picking' : ''} ${code ? 'coding' : ''} ${file === 3 ? 'imaging' : ''}`}
      ref={root}
      data-version={version}
      onClickCapture={choose}
    >
      <div className="preview-page" data-pick={files[file].path}>
        <Specimen version={version} file={file} source={source} />
      </div>
      {markers &&
        pins.map(({ n, left, top }) => (
          <m.button
            key={n.id}
            style={{ left, top }}
            aria-label={`标注 ${position(n, items)}`}
            title={n.text}
            className="pin"
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            onClick={() => focus(n)}
          >
            {position(n, items)}
          </m.button>
        ))}
    </div>
  )
}

const params = new URLSearchParams(location.search)

function App() {
  const [skin, setSkin] = useState(skinFromURL)
  const [example, resetExample] = useState(0)
  const [notes, setNotes] = useState(initialNotes)
  const [side, showSide] = useState(() => window.innerWidth >= 900)
  const [rail, showRail] = useState(true)
  const [file, setFile] = useState(() =>
    Math.max(
      0,
      files.findIndex((f) => f.path === params.get('file')),
    ),
  )
  const [version, setVersion] = useState(3)
  const [base, setBase] = useState<number | undefined>(() => (params.get('base') === '2' ? 2 : undefined))
  const [source, showSource] = useState(params.get('view') === 'source')
  const [scope, setScope] = useState<'here' | 'open'>('here')
  const [marking, mark] = useState(false)
  const [editor, pick] = useState<Anchor>()
  const [target, point] = useState<Item>()
  const [hover, hoverOn] = useState<Item>()
  const [markers, place] = useState(false)
  const [notice, announce] = useState<{ text: string; x?: number; y?: number }>()
  const vNotes = useMemo(() => notes.filter((n) => n.version === version), [notes, version])
  const viewSource = source && file < 2
  const setTheme = useCallback((s: Theme) => {
    if (!lab) return
    setSkin(s)
    hoverOn(undefined)
    if (location.hash !== `#${s}`) location.hash = s
  }, [])
  useLayoutEffect(() => {
    document.documentElement.dataset.skin = skin
    document.documentElement.lang = 'zh-Hans'
    document.title =
      skin === 'light'
        ? '徒步路线详情页 · Artiflux'
        : lab
          ? `Artiflux · 设计对照 · ${themes[skin].name}`
          : `Artiflux · ${themes[skin].name} / ${themes[skin].en}`
  }, [skin])
  useEffect(() => {
    if (skin === 'light') {
      const root = document.documentElement
      const pointer = () => root.removeAttribute('data-tabs')
      // Tab navigation keeps an outline. Pointer interactions and Esc leave the surface clear.
      const off = (e: KeyboardEvent) => {
        if (e.key === 'Tab') root.toggleAttribute('data-tabs', true)
        if (e.key === 'Escape') pointer()
        if (e.code !== 'KeyS' || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || e.repeat) return
        if ((e.target as HTMLElement)?.closest?.('input,textarea,[contenteditable=true]')) return
        root.toggleAttribute('data-flat', true)
      }
      const restore = (e: KeyboardEvent | FocusEvent) => {
        if (!('code' in e) || e.code === 'KeyS') root.removeAttribute('data-flat')
      }
      window.addEventListener('pointerdown', pointer, true)
      window.addEventListener('keydown', off, true)
      window.addEventListener('keyup', restore)
      window.addEventListener('blur', restore)
      return () => {
        window.removeEventListener('pointerdown', pointer, true)
        window.removeEventListener('keydown', off, true)
        window.removeEventListener('keyup', restore)
        window.removeEventListener('blur', restore)
      }
    }
    const listener = () => setSkin(skinFromURL())
    if (lab) window.addEventListener('hashchange', listener)
    return () => window.removeEventListener('hashchange', listener)
  }, [])
  useEffect(() => {
    // When opened as a real Artifact, attach the visible direction to the host's review context.
    const api = (window as Window & { artiflux?: { setContext: (ctx: object) => void } }).artiflux
    api?.setContext({
      design: skin,
      example: files[file].path,
      version,
      compareWith: base,
      source: viewSource,
      side,
      scope,
    })
  }, [skin, version, file, base, viewSource, side, scope])
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => announce(undefined), notice.x === undefined ? 1710 : 1190)
    return () => clearTimeout(id)
  }, [notice])
  function clearSelection() {
    pick(undefined)
    mark(false)
    point(undefined)
    hoverOn(undefined)
  }
  function changeFile(i: number) {
    setFile(i)
    showSource(false)
    clearSelection()
  }
  function switchVersion(v: number) {
    if (base === v) setBase(version)
    setVersion(v)
    clearSelection()
  }
  function compare(v?: number) {
    clearSelection()
    setBase(v)
  }
  function setSidebar(on: boolean) {
    showSide(on)
    hoverOn(undefined)
    if (on && innerWidth < 900) mark(false)
  }
  function toggleSource() {
    showSource((s) => !s)
    clearSelection()
  }
  function focus(n: Item) {
    if (n.version !== version) {
      setVersion(n.version)
      setBase(undefined)
    }
    if (n.file !== file) setFile(n.file)
    mark(false)
    pick(undefined)
    hoverOn(undefined)
    showSource(!!n.source)
    point({ ...n })
    showSide(innerWidth >= 900)
  }
  function update(n: Item) {
    setNotes((old) => old.map((it) => (it.id === n.id ? n : it)))
    if (target?.id === n.id) point(undefined)
    hoverOn(undefined)
  }
  function save(text: string) {
    if (!editor) return
    const { target, quote, x, y } = editor
    const n: Item = {
      id: notes.length + 1,
      version,
      file,
      target,
      quote,
      text,
      source: viewSource,
      done: false,
      replies: [],
      time: '刚刚',
    }
    setNotes((old) => [...old, n])
    point(n)
    pick(undefined)
    announce({ text: '已提交', x, y })
  }
  async function copy(text: string) {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text)
      else {
        const temp = document.createElement('input')
        temp.value = text
        temp.style.cssText = 'position:fixed;opacity:0;left:-9999px;top:0'
        document.body.append(temp)
        temp.select()
        const copied = document.execCommand('copy')
        temp.remove()
        if (!copied) throw new Error('copy')
      }
      announce({ text: `已复制示例引用  ${text}` })
    } catch {
      announce({ text })
    }
  }
  function reset() {
    resetExample((n) => n + 1)
    setNotes(initialNotes)
    setVersion(3)
    changeFile(0)
    setBase(undefined)
    setScope('here')
    showRail(true)
    showSide(innerWidth >= 900)
    place(false)
    announce({ text: '已重置示例' })
  }
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.shiftKey ||
        e.repeat ||
        e.isComposing ||
        editor
      )
        return
      if ((e.target as HTMLElement)?.closest?.('input,textarea,[contenteditable=true]')) return
      if (document.querySelector('.modal,.menu')) return
      if (lab && /^[1-4]$/.test(e.key)) {
        setTheme(keys[Number(e.key) - 1])
        return
      }
      if (e.key === 'Escape') {
        if (marking) mark(false)
        else if (innerWidth < 900 && side) setSidebar(false)
        else if (base) compare()
      }
      if (e.key.toLowerCase() === 'a') {
        mark(!marking)
        if (innerWidth < 900) showSide(false)
      }
      if (e.key.toLowerCase() === 'd') compare(base ? undefined : version === 1 ? 2 : version - 1)
      if (e.key.toLowerCase() === 'n') setSidebar(!side)
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [version, base, editor, marking, side, setTheme])
  const mode = skin === 'light' ? { weight: 510, damping: 42 } : themes[skin]
  const showFiles = skin === 'studio' || ((skin === 'graphite' || skin === 'light') && rail)
  const previewKey = `${example}-${file}-${viewSource}`
  const controls = (
    <MarkTools
      skin={skin}
      file={file}
      source={viewSource}
      toggleSource={toggleSource}
      marking={marking}
      mark={mark}
    />
  )
  return (
    <MotionConfig
      reducedMotion="user"
      transition={{ type: 'spring', stiffness: Number(mode.weight), damping: Number(mode.damping) }}
    >
      {lab && skin !== 'light' && <LabBar skin={skin} change={setTheme} reset={reset} />}
      <div
        className={`bench ${skin} ${side ? 'with-notes' : ''} ${showFiles ? 'with-files' : ''} ${base ? 'comparing' : ''}`}
      >
        <LayoutGroup id={skin + (base ? '-compare' : '-single')}>
          <Header
            notes={vNotes}
            skin={skin}
            version={version}
            base={base}
            side={side}
            rail={showFiles}
            source={viewSource}
            file={file}
            onFile={changeFile}
            change={switchVersion}
            compare={compare}
            toggleSide={() => setSidebar(!side)}
            toggleRail={() => showRail(!rail)}
            toggleSource={toggleSource}
            copy={copy}
          />
          <div className="workspace" key={example}>
            {showFiles && (
              <FileRail skin={skin} notes={vNotes} file={file} onFile={changeFile} version={version} copy={copy} />
            )}
            <main className="stage" aria-label="文件预览">
              {base && (
                <m.div key="baseline" className="frame base" {...fade}>
                  <CompareHead v={base} other={version} change={setBase} />
                  <Preview
                    key={`left-${base}-${previewKey}`}
                    version={base}
                    file={file}
                    items={notes}
                    source={viewSource}
                    focus={focus}
                  />
                </m.div>
              )}
              <div className="frame current-frame" key="preview">
                {base && (
                  <CompareHead v={version} other={base} change={switchVersion} exit={() => compare()}>
                    {controls}
                  </CompareHead>
                )}
                <Preview
                  key={`right-${version}-${previewKey}`}
                  version={version}
                  file={file}
                  source={viewSource}
                  items={notes}
                  pick={pick}
                  marking={marking}
                  anchor={editor}
                  target={target}
                  hover={hover}
                  markers={markers}
                  focus={focus}
                />
                {!base && controls}
              </div>
            </main>
            <AnimatePresence initial={false}>
              {side && (
                <m.button
                  aria-label="收起侧栏"
                  className="screen-cover"
                  key="screen-cover"
                  onClick={() => setSidebar(false)}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                />
              )}
              {side && (
                <Notes
                  key="notes"
                  skin={skin}
                  version={version}
                  all={notes}
                  file={file}
                  scope={scope}
                  active={target?.id}
                  setScope={setScope}
                  close={() => setSidebar(false)}
                  focus={focus}
                  eye={markers}
                  toggleEye={() => place(!markers)}
                  update={update}
                  copy={copy}
                  hover={hoverOn}
                />
              )}
            </AnimatePresence>
          </div>
        </LayoutGroup>
      </div>
      {editor && <Composer anchor={editor} submit={save} cancel={() => pick(undefined)} />}
      <AnimatePresence>
        {notice && !editor && (
          <div
            key={notice.text + (notice.x ?? '')}
            className="receipt-position"
            style={
              notice.x == null
                ? {}
                : {
                    top: Math.max(28, Math.min(innerHeight - 43, (notice.y ?? 0) + 16)),
                    left: Math.max(65, Math.min(innerWidth - 65, notice.x)),
                  }
            }
          >
            <m.div
              className="receipt"
              role="status"
              initial={{ opacity: 0, y: 5, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.94 }}
            >
              <Check />
              {notice.text}
            </m.div>
          </div>
        )}
      </AnimatePresence>
    </MotionConfig>
  )
}

createRoot(document.getElementById('root')!).render(
  <LazyMotion strict features={domMax}>
    <Tooltip.Provider delay={380} closeDelay={20}>
      <App />
    </Tooltip.Provider>
  </LazyMotion>,
)
