import { copyFile, readdir, unlink } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'

export async function buildWeb(outdir, development = false) {
  const options = {
    bundle: true,
    platform: 'browser',
    target: 'es2022',
    jsx: 'automatic',
    loader: { '.woff2': 'file' },
    assetNames: 'fonts/[name]',
    outdir,
    minify: !development,
    sourcemap: development && 'inline',
    legalComments: 'eof',
  }
  const [app] = await Promise.all([
    build({
      ...options,
      entryPoints: { app: 'src/web/app.tsx' },
      format: 'esm',
      splitting: true,
      metafile: true,
      chunkNames: 'chunks/[name]-[hash]',
    }),
    build({ ...options, entryPoints: { bridge: 'src/web/bridge.ts' } }),
  ])
  const chunks = join(outdir, 'chunks')
  const outputs = new Set(Object.keys(app.metafile.outputs).map((path) => resolve(path)))
  for (const name of await readdir(chunks)) {
    const path = resolve(chunks, name)
    if (!outputs.has(path)) await unlink(path)
  }
  await copyFile('src/web/ui/fonts/OFL.txt', join(outdir, 'fonts/OFL.txt'))
  await copyFile('src/web/file-icons.svg', join(outdir, 'file-icons.svg'))
  await copyFile('src/web/index.html', join(outdir, 'index.html'))
}
