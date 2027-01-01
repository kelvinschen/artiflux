import { rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { type BuildOptions, build } from 'esbuild'

process.chdir(import.meta.dirname)
const dev = process.argv.includes('--dev')
const web = resolve(dev ? '.artiflux/dev/web' : 'dist/web')
const browser = {
  bundle: true,
  outdir: web,
  target: 'es2022',
  minify: !dev,
  sourcemap: dev && 'inline',
  legalComments: 'eof',
} satisfies BuildOptions

await rm(dev ? web : 'dist', { recursive: true, force: true })
await Promise.all([
  build({
    ...browser,
    entryPoints: [
      'src/web/app.tsx',
      'src/web/index.html',
      'src/web/brand/*.svg',
      'src/web/file-icons.svg',
      { in: 'src/web/ui/fonts/OFL.txt', out: 'fonts/OFL' },
    ],
    loader: { '.woff2': 'file', '.html': 'copy', '.svg': 'copy', '.txt': 'copy' },
    assetNames: 'fonts/[name]',
    jsx: 'automatic',
    format: 'esm',
    splitting: true,
    chunkNames: 'chunks/[name]-[hash]',
  }),
  // Injected into reviewed HTML, so it cannot import chunks from the workspace.
  build({ ...browser, entryPoints: ['src/web/bridge.ts'], format: 'iife' }),
])

if (dev) {
  const { start } = await import('./src/server/server.ts')
  const { origin } = await start({ web })
  console.log(`Artiflux dev  ${origin}`)
} else {
  await build({
    entryPoints: [
      { in: 'src/cli/main.ts', out: 'cli' },
      { in: 'src/server/index.ts', out: 'server' },
      'src/cli/skills/**/*.md',
    ],
    loader: { '.md': 'copy' },
    outbase: 'src/cli',
    outdir: 'dist',
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
  })
}
