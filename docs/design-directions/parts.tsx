import { Button } from '@base-ui/react/button'
import { Popover } from '@base-ui/react/popover'
import { Tooltip } from '@base-ui/react/tooltip'
import { Dialog } from '@base-ui/react/dialog'
import * as m from 'motion/react-m'
import {
  Check,
  ChevronDown,
  Columns2,
  X,
  ChevronRight,
  ArrowUpRight,
  Eye,
  CodeXml,
  Copy,
  PanelRight,
  MessageSquareText,
  PanelLeft,
  SwatchBook,
  RotateCcw,
  Layers3,
  GitCommitHorizontal,
  ArrowDownRight,
} from 'lucide-react'
import { type CSSProperties, type ReactNode, type MouseEventHandler, useState } from 'react'
import { themes, keys, files, deliveries, type Theme, type ComparisonTheme, type Item, refFor } from './data'
import { summer, autumn } from './specimen'

export const enter = { initial: { opacity: 0, scale: 0.982, y: -4 }, animate: { opacity: 1, scale: 1, y: 0 } }
export const fade = {
  initial: { opacity: 0, y: 5 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: 3 },
  transition: { duration: 0.17 },
}
export const lab = document.documentElement.dataset.demo === 'index'

export function Logo() {
  return (
    <span className="brand" aria-label="Artiflux">
      <svg viewBox="0 0 28 28" aria-hidden="true">
        <path d="M1 24 11.85 4h5.68L6.68 24Z" />
        <path d="M10 24 18.6 8.15 21.45 13.4 15.68 24Z" />
        <path d="M19 24l4.14-7.65L27.3 24Z" />
      </svg>
      <b>Artiflux</b>
    </span>
  )
}

export function Tool({
  label,
  shortcut,
  children,
  onClick,
  active,
  className = '',
  disabled = false,
}: {
  label: string
  shortcut?: string
  children: ReactNode
  onClick: MouseEventHandler<HTMLButtonElement>
  active?: boolean
  className?: string
  disabled?: boolean
}) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        render={<Button />}
        className={`tool press ${className}`}
        aria-label={label}
        aria-pressed={active}
        onClick={onClick}
        disabled={disabled}
      >
        {children}
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner sideOffset={7} collisionPadding={6} className="z-tip">
          <Tooltip.Popup className="tip">
            {label}
            {shortcut && <kbd>{shortcut}</kbd>}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}

export function Picker({
  label,
  display,
  children,
  className,
  align = 'start',
}: {
  label: string
  display: ReactNode
  children: ReactNode
  className: string
  align?: 'start' | 'center' | 'end'
}) {
  return (
    <Popover.Root>
      <Popover.Trigger aria-label={label} className={`press picker ${className}`}>
        {display}
        <ChevronDown className="caret" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={8} align={align} collisionPadding={10} className="z-pop">
          <Popover.Popup aria-label={label} className={`menu ${className}-menu`} render={<m.div {...enter} />}>
            {children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
export const Pick = Popover.Close

export function Modal({
  label,
  onCancel,
  children,
  className,
  style,
}: {
  label: string
  onCancel: () => void
  children: ReactNode
  className: string
  style?: CSSProperties
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onCancel()
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className={`veil ${className}-veil`} />
        <Dialog.Viewport className="modal-layer">
          <Dialog.Popup
            initialFocus={() => document.querySelector<HTMLTextAreaElement>('.editor textarea') ?? true}
            className={`modal ${className}`}
            style={style}
            aria-label={label}
            render={<m.div {...enter} />}
          >
            {children}
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
export const Dismiss = Dialog.Close

function VersionPicker({
  v,
  other,
  change,
  compare,
}: {
  v: number
  other?: number
  change: (n: number) => void
  compare?: (n: number) => void
}) {
  return (
    <Picker
      className="version"
      label={compare ? '版本历史' : '选择对比版本'}
      display={
        <>
          <GitCommitHorizontal className="commit" />
          <span>#{v}</span>
        </>
      }
    >
      <div className="menutitle">
        {compare ? '版本历史' : '选择对比版本'} <small>{deliveries.length}</small>
      </div>
      {deliveries
        .filter((d) => compare || d.num !== other)
        .map((d) => (
          <div key={d.num} className={`v-row ${d.num === v ? 'current' : ''}`}>
            <Pick
              onClick={() => change(d.num)}
              className="version-option"
              aria-current={d.num === v ? 'true' : undefined}
            >
              <b>#{d.num}</b>
              <span>
                {d.subject}
                <small>{d.when}</small>
              </span>
              {d.num === v && <Check />}
            </Pick>
            {compare && d.num !== v && (
              <Pick
                className="inline-compare press"
                aria-label={`与 #${d.num} 对比`}
                title={`与 #${d.num} 对比`}
                onClick={() => compare(d.num)}
              >
                <Columns2 />
              </Pick>
            )}
          </div>
        ))}
    </Picker>
  )
}

export function ViewSwitch({ source, toggle }: { source: boolean; toggle: () => void }) {
  return (
    <div className="view-switch well" aria-label="视图">
      {(['预览', '源码'] as const).map((s, i) => (
        <Tool
          label={s}
          key={s}
          active={source === !!i}
          onClick={() => {
            if (source !== !!i) toggle()
          }}
        >
          {source === !!i && <m.span className="glider" layoutId="viewMode" />}
          {i ? <CodeXml /> : <Eye />}
          <span className="view-name">{s}</span>
        </Tool>
      ))}
    </div>
  )
}

interface HeaderProps {
  skin: Theme
  file: number
  version: number
  notes: Item[]
  base?: number
  side: boolean
  rail: boolean
  source: boolean
  onFile: (i: number) => void
  change: (v: number) => void
  compare: (v?: number) => void
  toggleSide: () => void
  toggleRail: () => void
  toggleSource: () => void
  copy: (ref: string) => void
}

function FilePicker({ file, onFile }: { file: number; onFile: (i: number) => void }) {
  const Icon = files[file].Icon
  return (
    <Picker
      label="切换文件"
      className="file-selector"
      display={
        <>
          <Icon />
          <span>{files[file].path}</span>
        </>
      }
    >
      <div className="menutitle">
        文件 <small>{files.length}</small>
      </div>
      {files.map(({ path, Icon }, i) => (
        <Pick
          className="file-option"
          key={path}
          aria-current={i === file ? 'true' : undefined}
          onClick={() => onFile(i)}
        >
          <Icon />
          <span>{path}</span>
          {i === file && <Check />}
        </Pick>
      ))}
    </Picker>
  )
}

function LightHeader(p: HeaderProps) {
  const { file, version, notes, base, rail, side } = p
  const toggle = (
    <Tool className="rail-toggle" label={rail ? '收起文件栏' : '展开文件栏'} onClick={p.toggleRail}>
      <PanelLeft />
    </Tool>
  )
  return (
    <>
      {rail && (
        <div className="identity rail-head">
          <Logo />
          {toggle}
        </div>
      )}
      <header className="top">
        <div className="identity folded-brand">
          {rail ? (
            <Logo />
          ) : (
            <>
              {toggle}
              <Logo />
            </>
          )}
        </div>
        <strong className="work-title">徒步路线详情页</strong>
        <VersionPicker v={version} change={p.change} compare={p.compare} />
        <div className="filepick-wrap">
          <span className="crumb-sep" aria-hidden="true">
            /
          </span>
          <FilePicker file={file} onFile={p.onFile} />
        </div>
        <span className="grow" />
        {file < 2 && <ViewSwitch source={p.source} toggle={p.toggleSource} />}
        <div className="head-actions">
          <Tool
            label={base ? '退出对比' : '对比上一版'}
            active={!!base}
            shortcut="D"
            onClick={() => p.compare(base ? undefined : version === 1 ? 2 : version - 1)}
          >
            <Columns2 />
          </Tool>
          <Tool label="复制交付引用" className="copy-version" onClick={() => p.copy(refFor(version))}>
            <Copy />
          </Tool>
          {!side && (
            <Tool label="展开标注栏" className="notes-btn" shortcut="N" onClick={p.toggleSide}>
              <MessageSquareText />
              <span className="count">{notes.length}</span>
            </Tool>
          )}
        </div>
      </header>
    </>
  )
}

export function Header(p: HeaderProps) {
  if (p.skin === 'light') return <LightHeader {...p} />
  const { skin, file, version, notes, base, source } = p
  const paper = skin === 'proof'
  const dark = skin === 'graphite'
  const light = skin === 'porcelain'
  return (
    <>
      <header className="top">
        <div className="identity">
          <Logo />
          {dark && (
            <Tool className="rail-toggle" label={p.rail ? '收起文件栏' : '展开文件栏'} onClick={p.toggleRail}>
              <PanelLeft />
            </Tool>
          )}
        </div>
        <span className="crumb-sep" aria-hidden="true">
          {light ? '/' : <ChevronRight />}
        </span>
        <strong className="work-title">徒步路线详情页</strong>
        <VersionPicker v={version} change={p.change} compare={p.compare} />
        <div className={`filepick-wrap ${!p.rail || light ? 'shown' : ''}`}>
          <span className="crumb-sep" aria-hidden="true">
            {light ? '/' : <ChevronRight />}
          </span>
          <FilePicker file={file} onFile={p.onFile} />
        </div>
        <span className="grow" />
        {file < 2 && skin !== 'studio' && !paper && <ViewSwitch source={source} toggle={p.toggleSource} />}
        <div className="head-actions">
          <Tool label="复制交付引用" onClick={() => p.copy(refFor(version))}>
            <Copy />
          </Tool>
          <Tool
            label={base ? '退出对比' : '对比上一版'}
            active={!!base}
            shortcut="D"
            onClick={() => p.compare(base ? undefined : version === 1 ? 2 : version - 1)}
          >
            <Columns2 />
            <span className="compare-label">{base ? '退出对比' : '对比'}</span>
          </Tool>
          <span className="divider" />
          <Tool
            label={p.side ? '收起标注栏' : '展开标注栏'}
            active={p.side}
            className="notes-btn"
            shortcut="N"
            onClick={p.toggleSide}
          >
            {dark ? <PanelRight /> : <MessageSquareText />}
            <span className="count">{notes.length}</span>
          </Tool>
        </div>
      </header>
      {paper && (
        <div className="folio-line">
          <span className="folio-label">文件索引</span>
          {files.map(({ path, short, Icon }, i) => (
            <Button
              key={path}
              className="folio-item"
              aria-label={path}
              onClick={() => p.onFile(i)}
              aria-pressed={file === i}
            >
              <code>0{i + 1}</code>
              <Icon />
              <span className="folio-path">{path}</span>
              <span className="folio-short">{short}</span>
              {file === i && <m.div layoutId="ink" className="ink" />}
            </Button>
          ))}
          <span className="grow" />
          {file < 2 && <ViewSwitch source={source} toggle={p.toggleSource} />}
        </div>
      )}
    </>
  )
}

function MiniPage({ file, v }: { file: number; v: number }) {
  return (
    <span className={`thumbnail thumb-${file}`}>
      {(file === 0 || file === 3) && <img alt="" src={v === 3 ? summer : autumn} />}
      {file === 0 && (
        <>
          <strong>Seceda</strong>
          <span className="tinyrule" />
        </>
      )}
      {file === 1 && (
        <>
          <span className="tiny-title" />
          {[62, 84, 72, 48, 82].map((n) => (
            <i key={n} style={{ width: n + '%' }} />
          ))}
        </>
      )}
      {file === 2 && (
        <>
          <b>{'{}'}</b>
          <i />
          <i />
          <i />
        </>
      )}
    </span>
  )
}

export function FileRail({
  skin,
  notes,
  file,
  onFile,
  version,
  copy,
}: Pick<HeaderProps, 'skin' | 'notes' | 'file' | 'onFile' | 'version' | 'copy'>) {
  const studio = skin === 'studio'
  return (
    <aside className="file-rail" aria-label="文件列表">
      {!studio && (
        <div className="rail-title">
          文件 <span>{files.length}</span>
        </div>
      )}
      {files.map(({ Icon, path, short }, i) => {
        const count = notes.filter((n) => n.file === i).length
        return (
          <Button
            key={path}
            className="file-item press"
            aria-label={path}
            aria-current={i === file ? 'true' : undefined}
            onClick={() => onFile(i)}
          >
            {skin === 'light' && i === file && <m.span layoutId="active-file" className="file-highlight" />}
            {studio ? <MiniPage file={i} v={version} /> : <Icon />}
            <span>{studio ? short : path}</span>
            {!studio && count > 0 && <small>{count}</small>}
          </Button>
        )
      })}
      {!studio && (
        <Button className="rail-copy" onClick={() => copy(refFor(version))} aria-label="复制版本引用">
          <GitCommitHorizontal />
          {refFor(version)} <Copy />
        </Button>
      )}
    </aside>
  )
}

export function CompareHead({
  v,
  other,
  change,
  exit,
  children,
}: {
  v: number
  other: number
  change: (n: number) => void
  exit?: () => void
  children?: ReactNode
}) {
  return (
    <div className="compare-head">
      <VersionPicker v={v} other={other} change={change} />
      <span>{deliveries.find((d) => d.num === v)?.subject}</span>
      {children}
      {exit && (
        <Tool label="关闭对比" onClick={exit}>
          <X />
        </Tool>
      )}
    </div>
  )
}

function Principles({ skin, reset }: { skin: ComparisonTheme; reset: () => void }) {
  const item = themes[skin]
  const [checked, check] = useState(false)
  return (
    <>
      <div className="between">
        <span className="tiny">Artiflux / {item.en}</span>
        <Dismiss aria-label="关闭说明" className="tool">
          <X />
        </Dismiss>
      </div>
      <h2>{item.idea}</h2>
      <p>{item.audience}</p>
      <div className="material-test">
        <div className="well demo-toggle">
          {['预览', '源码'].map((name, i) => (
            <Button key={name} onClick={() => check(!!i)} aria-pressed={checked === !!i}>
              {checked === !!i && <m.span className="glider" layoutId="demo-view" />}
              {i ? <CodeXml /> : <Eye />}
              {name}
            </Button>
          ))}
        </div>
        <Button className="primary press" onClick={() => check(!checked)}>
          {checked ? '已选中' : '试按一下'}
          {checked ? <Check /> : <ArrowDownRight />}
        </Button>
      </div>
      <div className="between samples">
        <div className="chips">
          {['--desk', '--panel', '--ink', '--accent'].map((v) => (
            <i style={{ background: `var(${v})` }} key={v} />
          ))}
        </div>
        <span>{item.corners} 圆角</span>
        <span>{item.motion}</span>
      </div>
      <p>{item.detail}</p>
      <p>{item.trade}</p>
      <div className="between help-foot">
        <Button onClick={reset}>
          <RotateCcw />
          重置示例
        </Button>
        <span>演示标注仅在当前页有效</span>
      </div>
    </>
  )
}

export function LabBar({
  skin,
  change,
  reset,
}: {
  skin: ComparisonTheme
  change: (s: Theme) => void
  reset: () => void
}) {
  const [info, setInfo] = useState(false)
  return (
    <>
      <div className="labbar" role="navigation" aria-label="设计对照">
        <span className="lab-name">
          <Layers3 />
          设计对照
        </span>
        <div className="lab-list">
          {keys.map((k) => (
            <Button aria-pressed={skin === k} className="lab-tab" key={k} onClick={() => change(k)}>
              {skin === k && (
                <m.span
                  className="lab-highlight"
                  layoutId="lab-active"
                  transition={{ type: 'spring', stiffness: 450, damping: 37 }}
                />
              )}
              <kbd>{themes[k].key}</kbd>
              <span>{themes[k].name}</span>
              <small>{themes[k].en}</small>
            </Button>
          ))}
        </div>
        <span className="lab-end">
          <Button onClick={() => setInfo(true)} className="about" aria-label="设计说明">
            <SwatchBook />
            <span>设计说明</span>
          </Button>
          <a
            href={`./${skin}.html`}
            target="_blank"
            rel="noreferrer"
            title="单独打开此方案"
            aria-label="单独打开此方案"
          >
            <ArrowUpRight />
          </a>
        </span>
      </div>
      {info && (
        <Modal label="设计说明" onCancel={() => setInfo(false)} className="principles">
          <Principles
            skin={skin}
            reset={() => {
              reset()
              setInfo(false)
            }}
          />
        </Modal>
      )}
    </>
  )
}
