import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { expect, test } from '@playwright/test'
import { Library } from '../../src/app/library.ts'
import { createAppServer } from '../../src/server/server.ts'

test('a team signs in, reviews a published page and answers its agent', async ({ page, browser }, info) => {
  const port = 44900 + info.workerIndex
  const url = `http://127.0.0.1:${port}`
  const hub = new Library({ home: info.outputPath('hub'), origin: url, shared: true })
  const server = createAppServer(hub, resolve('dist/web')).listen(port, '127.0.0.1')
  await once(server, 'listening')
  // The server runs in this process, so it has to stay free to answer.
  const cli = async (args: string[], input = '') => {
    const env = { ...process.env, ARTIFLUX_HOME: info.outputPath('mine'), ARTIFLUX_AUTHOR: 'codex' }
    const running = promisify(execFile)(process.execPath, ['dist/cli.js', ...args, '--json'], { env })
    running.child.stdin!.end(input)
    return JSON.parse((await running).stdout)
  }
  try {
    await cli(['remote', 'add', 'team', url], hub.catalog.addToken('kyran'))
    const dir = info.outputPath('night-review')
    cpSync('examples/night-review', dir, { recursive: true })
    writeFileSync(join(dir, 'app.js'), 'document.body.dataset.module = "ran"')
    writeFileSync(
      join(dir, 'page.html'),
      '<!doctype html><img src="route.svg"><p id="seat">余 8 张</p><script type="module" src="app.js"></script>',
    )
    const { ref } = await cli(['deliver', dir, '--file', 'page.html'])
    const id = ref.split('@')[0]
    const own = await cli(['annotate', ref, 'page.html', '-m', '我自己先记一条'])
    await cli(['publish', id, '--yes'])

    // A link leads to the login and then on to the page it named.
    await page.goto(`${url}/a/${id}/1?file=page.html`)
    await page.getByLabel('访问令牌').fill('artiflux_wrong')
    await page.getByRole('button', { name: '登录' }).click()
    await expect(page.getByRole('alert')).toBeVisible()
    await page.getByLabel('访问令牌').fill(hub.catalog.addToken('lin'))
    await page.getByLabel('访问令牌').press('Enter')

    // The sandbox sends no cookie, yet the page still loads its own files.
    const guest = page.frameLocator('iframe[title=Artifact]')
    await expect(guest.locator('body')).toHaveAttribute('data-module', 'ran')
    expect(await guest.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
    await expect(page.locator('.blocked')).toHaveCount(0)

    await page.locator('.capsule').click()
    await guest.locator('#seat').click()
    await page.getByLabel('标注意见').fill('再亮一点')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('status').filter({ hasText: '已提交' })).toBeVisible()
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: '标注', exact: true }).click()
    const mine = page.locator('.thread', { hasText: '再亮一点' })
    const theirs = page.locator(`[data-note="${own.id}"]`)
    await expect(mine).toContainText('lin · ')
    await expect(theirs).toContainText('kyran/codex · ')
    await expect(mine.getByRole('button', { name: '删除标注' })).toHaveCount(1)
    await expect(theirs.getByRole('button', { name: '删除标注' })).toHaveCount(0)
    expect((await cli(['annotate', id])).annotations[0]).toMatchObject({ text: '再亮一点', author: 'lin' })

    await page.getByRole('button', { name: '评审结论' }).click()
    await page.getByRole('button', { name: '需修改', exact: true }).last().click()
    await expect(page.getByRole('button', { name: '评审结论' })).toHaveText('需修改')
    expect((await cli(['review', ref, '--wait', '5'])).review).toMatchObject({
      verdict: 'changes_requested',
      author: 'lin',
    })

    // A session that ends does not cost the reviewer a half-written note.
    await page.locator('.capsule').click()
    await guest.locator('#seat').click()
    await page.getByLabel('标注意见').fill('写到一半')
    hub.catalog.removeToken('lin')
    await page.getByLabel('访问令牌').fill(hub.catalog.addToken('lin'))
    await page.getByLabel('访问令牌').press('Enter')
    await expect(page.getByLabel('访问令牌')).toHaveCount(0)
    await expect(page.getByLabel('标注意见')).toHaveValue('写到一半')

    // Someone else's browser knows nothing. Signing out has the same effect here.
    const stranger = await (await browser.newContext()).newPage()
    await stranger.goto(url)
    await expect(stranger.getByLabel('访问令牌')).toBeVisible()
    await page.goto(url)
    await expect(page.locator('.account')).toContainText('lin')
    await expect(page.locator('.recent-item')).toContainText('kyran/codex')
    await page.getByRole('button', { name: '退出' }).click()
    await expect(page.getByLabel('访问令牌')).toBeVisible()
  } finally {
    server.close()
    server.closeAllConnections()
    hub.close()
  }
})

test('an old local link leads to the server the artifact moved to', async ({ page }, info) => {
  const port = 45900 + info.workerIndex
  const origin = `http://127.0.0.1:${port}`
  const lib = new Library({ home: info.outputPath('mine'), origin })
  const server = createAppServer(lib, resolve('dist/web')).listen(port, '127.0.0.1')
  await once(server, 'listening')
  try {
    const dir = info.outputPath('night-review')
    cpSync('examples/night-review', dir, { recursive: true })
    const { ref } = lib.deliver(dir)
    const id = ref.split('@')[0]
    lib.catalog.bind(id, 'https://art.example.com', () => {})
    const path = `/a/${id}/1?file=review.md`
    const moved = await page.request.get(origin + path, { maxRedirects: 0 })
    expect(moved.headers().location).toBe(`https://art.example.com${path}`)
    // The working directory is still here, so its live preview is too.
    await page.goto(`${origin}/preview/${id}`)
    await expect(page.frameLocator('iframe[title=Artifact]').getByText('湖畔快线')).toBeVisible()
  } finally {
    server.close()
    server.closeAllConnections()
    lib.close()
  }
})
