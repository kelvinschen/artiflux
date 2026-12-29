import { FileCode2, FileText, Braces, ImageIcon } from 'lucide-react'

export const themes = {
  studio: {
    name: '浮台',
    en: 'Studio',
    key: '1',
    idea: '把操作放在手边',
    material: '冷灰底 · 微凸按键 · 弹簧回位',
    audience: '适合在视觉稿、交互页和评审意见之间频繁切换。缩略图方便认图，底部工具条把查看源码和标注放在一起。',
    detail: '工具条底座略微下凹，选中的按键沿槽滑动。按下时阴影缩短，松手时有轻微回弹。',
    trade: '独立面板需要留出空隙，窄屏会收起左侧文件带。',
    motion: '轻回弹',
    corners: '16 px',
    weight: '380',
    damping: '32',
  },
  graphite: {
    name: '石墨',
    en: 'Graphite',
    key: '2',
    idea: '让导航退到暗处',
    material: '深石墨 · 亮边 · 快速收止',
    audience: '适合开发者连续读代码、找文件、复查多个版本。文件名与标注数量常驻，当前项只亮一层。',
    detail: '暗色表面用细亮边区分前后，工具条比背景略亮。切换时位移短，文件列表保持固定。',
    trade: '遇到大面积白色的交付页面时，预览与外框之间的明暗对比会更强。',
    motion: '快速收止',
    corners: '9 px',
    weight: '560',
    damping: '43',
  },
  porcelain: {
    name: '瓷白',
    en: 'Porcelain',
    key: '3',
    idea: '把空间留给交付内容',
    material: '中性白 · 短阴影 · 精确对齐',
    audience: '适合打开一条交付链接快速验收。版本和文件在同一条路径上，右侧只保留直接相关的意见。',
    detail: '底层用细线划分区域，主操作像一颗实心按键。菜单和输入框出现时才拉开空间距离。',
    trade: '大量文件来回切换时，需要多打开一次文件菜单。',
    motion: '克制缓出',
    corners: '10 px',
    weight: '480',
    damping: '41',
  },
  proof: {
    name: '校样',
    en: 'Proof',
    key: '4',
    idea: '在页边完成校阅',
    material: '纸白 · 朱红油墨 · 纸张边缘',
    audience: '适合逐段核对文稿、报告和验收清单。上方横排文件索引，右侧用校样编号对应原文。',
    detail: '纸张与桌面之间留一线投影。页签下方的朱红细线跟随切换，标注像在页边落下一笔。',
    trade: '纸张和衬线字的个性更强，面对色彩敏感的设计稿需要留意周边底色。',
    motion: '柔和落纸',
    corners: '3 px',
    weight: '310',
    damping: '33',
  },
} as const
export type ComparisonTheme = keyof typeof themes
export type Theme = ComparisonTheme | 'light'
export const keys = Object.keys(themes) as ComparisonTheme[]
export const files = [
  { path: 'index.html', short: '页面', Icon: FileCode2 },
  { path: '验收清单.md', short: '清单', Icon: FileText },
  { path: 'route.json', short: '数据', Icon: Braces },
  { path: 'seceda.jpg', short: '封面', Icon: ImageIcon },
]
export const deliveries = [
  { num: 3, subject: '调整首屏排版，补充海拔曲线', when: '今天  14:32' },
  { num: 2, subject: '更新封面，加入路线数据', when: '昨天  18:05' },
  { num: 1, subject: '首版徒步路线详情页', when: '周一  10:20' },
]
export const refFor = (version: number) => `a7fc20d861@${version}`
export type Item = {
  id: number
  file: number
  version: number
  target: string
  quote: string
  text: string
  source?: boolean
  replies: string[]
  done: boolean
  time: string
}
export const initialNotes: Item[] = [
  {
    id: 1,
    version: 3,
    file: 0,
    target: '.hero h1',
    quote: 'Seceda',
    text: '标题可以再往下移一点，给山脊多留些空间。',
    time: '14:38',
    done: false,
    replies: [],
  },
  {
    id: 2,
    version: 3,
    file: 0,
    target: '.elevation',
    quote: '海拔变化',
    text: '最高点标一下具体海拔吧，方便判断后半段的爬升。',
    time: '14:42',
    done: false,
    replies: ['同意，最好也能看出它在路线的哪个位置。'],
  },
  {
    id: 3,
    version: 3,
    file: 1,
    target: 'L6',
    quote: '预计用时包含途中休息。',
    text: '和页面上的用时口径保持一致。',
    time: '14:45',
    done: true,
    replies: ['已核对，两处都包含休息时间。'],
  },
  {
    id: 4,
    version: 2,
    file: 2,
    target: '$.distanceKm',
    quote: '"distanceKm": 8.6',
    text: '请确认这里是环线总长度，还是单程距离。',
    time: '昨天',
    done: false,
    replies: [],
  },
  {
    id: 5,
    version: 2,
    file: 0,
    target: '.stats',
    quote: '路线数据',
    text: '想同时看到爬升和路线难度。',
    time: '昨天',
    done: true,
    replies: ['已补充在第三版的数据栏。'],
  },
  {
    id: 6,
    version: 1,
    file: 0,
    target: '.hero h1',
    quote: 'Seceda',
    text: '保留地点名称，去掉大段说明，风景本身很有吸引力。',
    time: '周一',
    done: true,
    replies: [],
  },
]
export function position(note: Item, notes: Item[]) {
  return notes.filter((n) => n.version === note.version && n.id <= note.id).length
}
