import { useState, type MouseEvent, type PointerEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Gauge,
  MountainSnow,
  Route,
  Timer,
  MapPin,
  ArrowUp,
} from 'lucide-react'
import summer from './assets/seceda.jpg'
import autumn from './assets/autumn.jpg'
import './specimen.css'

export { summer, autumn }
const points = [
  1760, 1778, 1786, 1763, 1787, 1827, 1870, 1894, 1910, 1965, 1960, 1991, 2023, 2007, 2014, 2088, 2109, 2144, 2131,
  2114, 2134, 2193, 2208, 2274, 2301, 2298, 2356, 2378, 2352, 2339, 2346, 2381, 2436, 2469, 2480, 2518, 2488, 2497,
  2460, 2419, 2391, 2359, 2338, 2298, 2270, 2253, 2187, 2153, 2173, 2130, 2103, 2044, 1990, 1967, 1932, 1878, 1860,
  1835, 1809, 1814, 1775, 1760,
]
const coords = points.map((alt, i) => [(i * 480) / (points.length - 1), 125 - (alt - 1700) / 7.2])
const profile = coords.map(([x, y]) => `${x},${y}`).join(' ')
function Elevation({ version }: { version: number }) {
  const [index, setIndex] = useState<number>()
  const update = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    setIndex(Math.round((points.length - 1) * Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))))
  }
  const current = index ?? 35
  return (
    <div className="elevation" data-pick=".elevation" data-quote="海拔变化">
      <div className="graph-head">
        <h3>海拔变化</h3>
        <span>
          {index === undefined
            ? '海拔 / m'
            : `${((8.6 * current) / (points.length - 1)).toFixed(1)} km · ${points[current].toLocaleString('en-US')} m`}
        </span>
      </div>
      {version === 3 ? (
        <div className="graph">
          <svg
            viewBox="0 0 480 132"
            onPointerMove={update}
            onPointerLeave={() => setIndex(undefined)}
            preserveAspectRatio="none"
            aria-label="海拔剖面"
          >
            <defs>
              <linearGradient id={`relief-${version}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#668d6d" stopOpacity=".55" />
                <stop offset="1" stopColor="#91ab75" stopOpacity=".08" />
              </linearGradient>
            </defs>
            {[12, 48, 84, 120].map((y) => (
              <line
                key={y}
                x1="0"
                x2="480"
                y1={y}
                y2={y}
                stroke="#c4cbbd"
                strokeDasharray="3 4"
                strokeWidth=".9"
              />
            ))}
            <polygon points={`0,128 ${profile} 480,128`} fill={`url(#relief-${version})`} />
            <polyline
              points={profile}
              fill="none"
              stroke="#456c4c"
              vectorEffect="non-scaling-stroke"
              strokeWidth="1.7"
            />
            <line
              x1={coords[current][0]}
              x2={coords[current][0]}
              y1={coords[current][1]}
              y2="127"
              stroke="#456c4c"
              strokeDasharray="3 4"
            />
            <circle
              r="5"
              cx={coords[current][0]}
              cy={coords[current][1]}
              fill="#325b40"
              stroke="#fff"
              strokeWidth="2.5"
            />
          </svg>
          <div className="graph-axis">
            <span>0</span>
            <span>2</span>
            <span>4</span>
            <span>6</span>
            <span>8.6 km</span>
          </div>
        </div>
      ) : (
        <p>路线经过山脊最高点，后半程沿山坡返回起点。</p>
      )}
    </div>
  )
}

const stats = [
  { title: '路线长度', value: '8.6', unit: 'km', Icon: Route },
  { title: '累计爬升', value: '820', unit: 'm', Icon: MountainSnow },
  { title: '预计用时', value: '4.5', unit: 'h', Icon: Timer },
  { title: '路线难度', value: '中等', unit: '', Icon: Gauge },
]

function Site({ version }: { version: number }) {
  const [photo, setPhoto] = useState(0)
  const [favorite, save] = useState(false)
  const [open, setOpen] = useState(false)
  const fall = (version === 3) === (photo === 1)
  function jump(e: MouseEvent<HTMLElement>, selector: string) {
    e.currentTarget
      .closest('.alpine')
      ?.querySelector(selector)
      ?.scrollIntoView({
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
        block: 'start',
      })
  }
  return (
    <div className={`alpine edition-${version}`}>
      <div className="hero" data-pick=".hero" data-quote="Seceda · 封面">
        <img className="peak" alt="多洛米蒂山脉的塞切达山脊" src={summer} />
        <img className={`peak fall ${fall ? 'on' : ''}`} alt="秋日山脊" src={autumn} />
        <div className="shade" />
        <div className="trailnav">
          <strong data-pick=".wordmark" data-quote="Alto">
            <svg viewBox="0 0 34 26" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path d="M2 23 12 6l4 7L23 2l10 21M11 23l9-15M20 23l7-11" />
            </svg>
            Alto
          </strong>
          <nav>
            <button onClick={(e) => jump(e, '.overview')} data-pick=".nav-intro">
              路线概览
            </button>
            <button onClick={(e) => jump(e, '.gallery')} data-pick=".nav-view">
              沿途风景
            </button>
          </nav>
          <button
            className="keep"
            aria-label={favorite ? '取消收藏' : '收藏路线'}
            aria-pressed={favorite}
            onClick={() => save(!favorite)}
            data-pick=".save"
            data-quote="收藏路线"
          >
            <Bookmark size={16} fill={favorite ? 'currentColor' : 'none'} />
          </button>
        </div>
        <div className="hero-copy">
          <div className="region" data-pick=".region" data-quote="Dolomites, Italy">
            <MapPin size={14} /> Dolomites, Italy
          </div>
          <h1 data-pick=".hero h1">Seceda</h1>
          {version === 1 && <p data-pick=".tagline">穿越多洛米蒂山脉的高山草甸</p>}
        </div>
        <div className="gallery-control" data-pick=".gallery-control" data-quote="切换山景">
          <span>
            0{photo + 1} <i /> 02
          </span>
          <button aria-label="上一幅景色" onClick={() => setPhoto(1 - photo)}>
            <ArrowLeft size={16} />
          </button>
          <button aria-label="下一幅景色" onClick={() => setPhoto(1 - photo)}>
            <ArrowRight size={16} />
          </button>
        </div>
      </div>
      {version > 1 && (
        <div className="stats" data-pick=".stats" data-quote="路线数据">
          {stats.slice(0, version === 3 ? 4 : 3).map(({ Icon, title, value, unit }, i) => (
            <div key={title} data-pick={`.stat-${i + 1}`} data-quote={`${title} · ${value} ${unit}`}>
              <Icon />
              <div>
                <small>{title}</small>
                <b>
                  {value}
                  {unit && <em>{unit}</em>}
                </b>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="overview">
        <div className="summary" data-pick=".summary" data-quote="沿着山脊，走进多洛米蒂的腹地">
          <h3 data-pick=".summary h3">路线概览</h3>
          <p data-pick=".summary p">
            从塞切达山顶出发，沿着起伏的草甸向东。石灰岩尖峰在左，富内斯山谷在右，远处是层叠的阿尔卑斯群山。
          </p>
          {open && (
            <p data-pick=".summary p + p">
              穿过山脊下的木屋和牧场，回程的小径绕过一片碎石坡，最后回到山顶缆车站。
            </p>
          )}
          <button onClick={() => setOpen(!open)} aria-expanded={open} data-pick=".details">
            {open ? '收起' : '查看完整路线'}
            {open ? <ArrowUp size={14} /> : <ArrowUpRight size={14} />}
          </button>
        </div>
        <Elevation version={version} />
      </div>
      <div className="gallery" data-pick=".gallery" data-quote="沿途风景">
        <div>
          <h3>沿途风景</h3>
          <button onClick={(e) => jump(e, '.hero')} aria-label="回到顶部">
            <ArrowUp />
          </button>
        </div>
        <img alt="日落时分的金色山坡" src={autumn} />
        <p>Seceda, Val Gardena · 46°36′N 11°44′E</p>
      </div>
    </div>
  )
}

const checklist = [
  ['首屏构图', '页面先展示山脊和目的地，标题在小屏幕上保持完整，避免遮住主要峰顶。'],
  ['路线数据', '路线长度、累计爬升、预计用时与难度应与 route.json 一致。'],
  ['海拔曲线', '移动指针时显示当前位置的里程与海拔，移出后恢复完整曲线。'],
  ['图集与收藏', '左右箭头能切换季节，点击书签可以收藏本条路线，再次点击可取消。'],
]
function sections(version: number) {
  return checklist.filter((_, index) => version === 3 || index !== 2)
}

function Brief({ version }: { version: number }) {
  return (
    <article className="brief">
      <div className="brief-label">
        ALTO / ROUTES <span>0{version}</span>
      </div>
      <h1 data-pick="L1">路线详情页验收清单</h1>
      <p className="lead" data-pick="L3">
        本次评审以塞切达环线为样本，核对页面内容、排版和路线信息。
      </p>
      <blockquote data-pick="L6">预计用时包含途中休息。</blockquote>
      {sections(version).map(([h, txt], i) => (
        <section key={h} data-pick={`L${8 + i * 3}`} data-quote={txt}>
          <b>0{i + 1}</b>
          <div>
            <h2>{h}</h2>
            <p>{txt}</p>
          </div>
        </section>
      ))}
      <small>Alto / Field notes</small>
    </article>
  )
}

function linesFor(file: number, v: number): [string, string][] {
  if (file === 2) {
    const record: Record<string, string | number> = {
      name: 'Seceda',
      region: 'Dolomites, Italy',
      distanceKm: 8.6,
      ascentM: 820,
      durationHours: 4.5,
      difficulty: 'moderate',
      peakM: 2518,
      cover: 'seceda.jpg',
    }
    return JSON.stringify(record, null, 2)
      .split('\n')
      .map((line) => [line, line.includes(':') ? '$.' + line.split('"')[1] : '$'])
  }
  if (file === 1)
    return [
      ['# 路线详情页验收清单', 'L1'],
      ['', 'L2'],
      ['本次评审以塞切达环线为样本，核对页面内容、排版和路线信息。', 'L3'],
      ['', 'L4'],
      ['', 'L5'],
      ['> 预计用时包含途中休息。', 'L6'],
      ['', 'L7'],
      ...sections(v).flatMap(
        ([h, t], i) =>
          [
            [`## ${h}`, `L${8 + 3 * i}`],
            [t, `L${9 + i * 3}`],
            ['', `L${10 + i * 3}`],
          ] as [string, string][],
      ),
    ]
  return [
    ['<!doctype html>', 'L1'],
    ['<html lang="zh-Hans">', 'L2'],
    ['  <head>', 'L3'],
    ['    <title>Seceda · Alto</title>', 'L4'],
    ['  </head>', 'L5'],
    ['  <body>', 'L6'],
    ['    <header class="hero">', '.hero'],
    ['      <img src="seceda.jpg" />', 'L8'],
    ['      <nav>Alto</nav>', '.wordmark'],
    ['      <span>Dolomites, Italy</span>', '.region'],
    ['      <h1>Seceda</h1>', '.hero h1'],
    ['    </header>', 'L12'],
    ['    <main>', 'L13'],
    [v > 1 ? '      <section class="stats">' : '', '.stats'],
    [v > 1 ? '        <span>8.6 km</span>' : '', '.stat-1'],
    [v > 1 ? '        <span>820 m</span>' : '', '.stat-2'],
    [v > 1 ? '        <span>4.5 h</span>' : '', '.stat-3'],
    [v === 3 ? '        <span>中等</span>' : '', '.stat-4'],
    [v > 1 ? '      </section>' : '', 'L19'],
    ['      <section class="summary">', '.summary'],
    ['        <h2>路线概览</h2>', '.summary h3'],
    ['      </section>', 'L22'],
    [v === 3 ? '      <figure class="elevation"></figure>' : '', '.elevation'],
    ['    </main>', 'L24'],
    ['  </body>', 'L25'],
    ['</html>', 'L26'],
  ]
}

function Code({ file, version }: { file: number; version: number }) {
  return (
    <div className="code-sample">
      <div className="code-cap">
        {['HTML', 'Markdown', 'JSON'][file]} <span>{file === 0 ? '结构示例' : 'UTF-8'}</span>
      </div>
      {linesFor(file, version).map(([line, at], i) => (
        <div
          className="cline"
          key={i}
          data-pick={file === 0 || at === '$' ? `L${i + 1}` : at}
          data-quote={line.trim()}
        >
          <span>{i + 1}</span>
          <code>
            {line.split(/("[^"]*"|<\/?[a-z]+|\/?>|\d+(?:\.\d+)?)/g).map((part, index) => (
              <span
                key={index}
                className={
                  part.startsWith('"')
                    ? file === 2 && line.includes(part + ':')
                      ? 'prop'
                      : 'str'
                    : /^[<>]/.test(part)
                      ? 'tag'
                      : /^\d/.test(part)
                        ? 'num'
                        : ''
                }
              >
                {part}
              </span>
            ))}
          </code>
        </div>
      ))}
    </div>
  )
}

export function Specimen({ version, file, source }: { version: number; file: number; source: boolean }) {
  if (file === 3)
    return (
      <div className="image-sample">
        <img data-pick="seceda.jpg" data-quote="seceda.jpg" src={version === 3 ? summer : autumn} alt="Seceda" />
      </div>
    )
  if (source || file === 2) return <Code file={file} version={version} />
  return file === 1 ? <Brief version={version} /> : <Site version={version} />
}
