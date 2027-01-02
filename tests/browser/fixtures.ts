import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test as base, expect, type Page } from '@playwright/test'
import type { annotate } from '../../src/app/annotations.ts'
import { Library } from '../../src/app/library.ts'
import type { Feedback } from '../../src/core/model.ts'
import { createAppServer } from '../../src/server/server.ts'

interface Sample {
  lib: Library
  dir: string
  ref: string
  url: string
  cli: {
    (command: 'annotate', ref: string): Feedback
    (command: 'annotate', ref: string, ...args: string[]): ReturnType<typeof annotate>
    (command: 'show', id: string): Awaited<ReturnType<Library['show']>>
    (command: 'deliver', path: string, ...args: string[]): ReturnType<Library['deliver']>
    (command: 'preview', path: string): ReturnType<Library['preview']>
  }
}

export const test = base.extend<{ sample: Sample }>({
  sample: async ({ page }, use, info) => {
    const home = info.outputPath('library')
    const dir = info.outputPath('night-review')
    cpSync('examples/night-review', dir, { recursive: true })
    const host = '127.0.0.1'
    const port = 43900 + info.workerIndex
    const lib = new Library({ home, origin: `http://${host}:${port}` })
    const server = createAppServer(lib)
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.text().includes('Content Security Policy')) errors.push(m.text())
    })
    function cli(...args: string[]) {
      return JSON.parse(
        execFileSync(process.execPath, ['dist/cli.js', ...args, '--json'], {
          encoding: 'utf8',
          env: {
            ...process.env,
            FORCE_COLOR: undefined,
            ARTIFLUX_HOME: home,
            ARTIFLUX_HOST: host,
            ARTIFLUX_PORT: String(port),
          },
        }),
      )
    }
    try {
      server.listen(port, host)
      await once(server, 'listening')
      const { ref, url } = cli('deliver', dir, '--name', 'night-review', '-m', '核对票价')
      await use({ lib, dir, ref, url, cli })
      expect(errors).toEqual([])
    } finally {
      server.close()
      server.closeAllConnections()
      lib.close()
    }
  },
})

export function plainText(sample: Sample) {
  const text = Array.from({ length: 60 }, (_, i) => `第 ${i + 1} 班  余 ${i + 2} 张`).join('\n')
  writeFileSync(join(sample.dir, 'timetable.txt'), text)
  return sample.cli('deliver', sample.dir)
}

export async function submitNote(page: Page) {
  const button = page.getByRole('button', { name: '提交', exact: true })
  // The expanding editor clips the button even after its position is stable.
  await expect(button).toBeInViewport({ ratio: 1 })
  await button.click()
}

export { expect }
