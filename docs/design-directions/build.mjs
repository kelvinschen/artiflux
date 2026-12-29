import { build } from 'esbuild'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'

const root = import.meta.dirname
const { outputFiles } = await build({
  absWorkingDir: root,
  entryPoints: ['demo.tsx', 'themes.css', 'responsive.css', 'light.css'],
  outdir: 'site',
  bundle: true,
  platform: 'browser',
  target: 'es2022',
  jsx: 'automatic',
  minify: true,
  write: false,
  legalComments: 'eof',
  loader: { '.jpg': 'dataurl', '.woff2': 'dataurl' },
})
const style = (name) => outputFiles.find((f) => f.path.endsWith('/' + name + '.css')).text
const js = outputFiles.find((f) => f.path.endsWith('.js')).text.replace(/<\/script/gi, '<\\/script')
const fonts = await Promise.all([
  readFile(join(root, '../../src/web/ui/fonts/OFL.txt'), 'utf8'),
  readFile(join(root, 'assets/newsreader.LICENSE.txt'), 'utf8'),
])
const photos = [
  'Seceda, Italy — Jerry Kavan on Unsplash, https://unsplash.com/photos/USBmmRQNutE',
  'Seceda, Italy — Sarmat Batagov on Unsplash, https://unsplash.com/photos/FuGvsx78thA',
].join('\n')
await mkdir(join(root, 'site'), { recursive: true })
for (const [key, title] of Object.entries({
  light: '徒步路线详情页',
  index: '设计对照',
  studio: '浮台 · Studio',
  graphite: '石墨 · Graphite',
  porcelain: '瓷白 · Porcelain',
  proof: '校样 · Proof',
})) {
  if (process.argv[2] && key !== process.argv[2]) continue
  const css = style('demo') + (key === 'light' ? style('light') : style('themes') + style('responsive'))
  const html = `<!doctype html>
<html lang="zh-Hans" data-demo="${key}"${key === 'light' ? ' data-skin="light"' : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Artiflux · ${title}</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 28 28'%3E%3Cpath fill='%23${key === 'light' ? '90392d' : '4569f8'}' d='M1 24 11.85 4h5.68L6.68 24ZM10 24 18.6 8.15 21.45 13.4 15.68 24ZM19 24l4.14-7.65L27.3 24Z'/%3E%3C/svg%3E">
<style>${css}</style>
</head>
<body><div id="root"></div><script>${js}</script></body>
<!--
${photos}
${fonts.join('\n').replaceAll('--', '—')}
-->
</html>`
  await writeFile(join(root, 'site', key + '.html'), html)
  console.log(key + '.html', Math.round(Buffer.byteLength(html) / 1024) + ' KiB')
}
