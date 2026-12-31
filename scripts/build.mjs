import { chmod } from 'node:fs/promises'
import { build } from 'esbuild'
import { buildWeb } from './web.mjs'

await Promise.all([
  build({
    entryPoints: { cli: 'src/cli/main.ts', server: 'src/server/index.ts' },
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    outdir: 'dist',
  }),
  buildWeb('dist/web'),
])
await chmod('dist/cli.js', 0o755)
