import { join } from 'node:path'
import { Library } from '../app/library.ts'
import { start } from './server.ts'

const lib = new Library()
try {
  await start(lib, join(import.meta.dirname, 'web'))
  console.log(`Artiflux  ${lib.origin}`)
} catch (error) {
  lib.close()
  console.error(`Could not start Artiflux at ${lib.origin}`, (error as Error).message)
  process.exitCode = 1
}
