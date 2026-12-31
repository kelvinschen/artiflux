import { resolve } from 'node:path'
import { start } from '../src/server/server.ts'
import { buildWeb } from './web.mjs'

const web = resolve('.artiflux/dev/web')
await buildWeb(web, true)
const lib = await start(web)
console.log(`Artiflux dev  ${lib.origin}`)
