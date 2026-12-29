import { resolve } from 'node:path'
import { Library } from '../src/app/library.ts'
import { start } from '../src/server/server.ts'
import { buildWeb } from './web.mjs'

const web = resolve('.artiflux/dev/web')
await buildWeb(web, true)
const lib = new Library()
await start(lib, web)
console.log(`Artiflux dev  ${lib.origin}`)
