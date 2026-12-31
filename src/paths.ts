import { hash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export const web = resolve(import.meta.dirname, import.meta.filename.endsWith('.ts') ? '../dist/web' : 'web')
export const skill = resolve(import.meta.dirname, '../skills/artiflux')
export const buildId = () => hash('sha256', readFileSync(import.meta.filename)).slice(0, 16)
