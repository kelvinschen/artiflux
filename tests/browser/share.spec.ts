import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import { feedback } from '../../src/app/annotations.ts'
import { Library } from '../../src/app/library.ts'
import { createAppServer } from '../../src/server/server.ts'
import { test as base, expect } from './fixtures.ts'

const test = base.extend<{ hub: Library }>({
  hub: async ({ sample }, use, info) => {
    const host = new URL(sample.url).hostname
    const port = 46900 + info.workerIndex
    const hub = new Library({ home: info.outputPath('hub'), origin: `http://${host}:${port}`, shared: true })
    const server = createAppServer(hub, resolve('dist/web')).listen(port, host)
    await once(server, 'listening')
    try {
      await use(hub)
    } finally {
      server.close()
      server.closeAllConnections()
      hub.close()
    }
  },
})

test('sharing uses the current name and keeps the dialog still while checking the team', async ({
  page,
  sample,
  hub,
}) => {
  const { origin } = hub
  let preview = Promise.withResolvers<void>()
  try {
    sample.lib.catalog.login(origin, hub.catalog.addToken('lin'), 'lin')
    const requests: unknown[] = []
    await page.route('**/api/share', async (route) => {
      requests.push(route.request().postDataJSON())
      await preview.promise
      await route.continue()
    })
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.goto(sample.url)
    await page.evaluate(() => navigator.clipboard.writeText('未分享'))
    const trigger = page.getByRole('button', { name: '分享到团队' })
    const dialog = page.getByRole('dialog', { name: '分享到团队' })
    const submit = dialog.getByRole('button', { name: '分享', exact: true })
    await trigger.click()
    await expect(dialog).toContainText('night-review')
    await expect(dialog).toContainText(new URL(origin).host)
    await expect(submit).toBeDisabled()
    const team = dialog.getByText(new URL(origin).host, { exact: true })
    const layout = () => Promise.all([dialog.boundingBox(), submit.boundingBox(), team.boundingBox()])
    const before = await layout()
    expect(before[0]!.width).toBeGreaterThan(before[0]!.height)
    preview.resolve()
    await expect(submit).toBeEnabled()
    expect(await layout()).toEqual(before)
    await expect(dialog.getByRole('textbox')).toHaveCount(0)
    const scope = dialog.getByRole('button', { name: '分享范围' })
    await scope.click()
    await expect(page.getByText('1 个版本 · 0 条标注 · 0 个页面结果')).toBeVisible()
    await expect(page.getByText(`${origin}/a/night-review`)).toBeVisible()
    await expect(page.locator('.share-scope pre')).toContainText('review.md')
    await page.keyboard.press('Escape')
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: '取消' }).click()
    await expect(page.locator('.dialog')).toHaveCount(0)
    await expect(trigger).toBeFocused()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('未分享')
    await trigger.click()
    await expect(submit).toBeEnabled()
    const request = { id: sample.lib.catalog.find('night-review').id, server: origin }
    expect(requests).toEqual([request])
    await scope.click()
    preview = Promise.withResolvers<void>()
    sample.cli('annotate', sample.ref, 'review.md', '-m', '新意见')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(submit).toBeDisabled()
    await expect(page.locator('.share-scope')).toContainText('0 条标注')
    preview.resolve()
    await expect(page.locator('.share-scope')).toContainText('1 条标注')
    await page.keyboard.press('Escape')
    await submit.click()
    await expect(page.getByText('团队链接已复制')).toBeVisible()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${origin}/a/night-review`)
    await expect(page).toHaveURL(`${origin}/a/night-review/v1`)
    expect(requests).toEqual([request, request, { ...request, yes: true }])
    expect(hub.catalog.find('night-review').id).toBe(request.id)
  } finally {
    preview.resolve()
  }
})

test('a completed share keeps the selected link available if the browser refuses to copy', async ({
  page,
  sample,
  hub,
}) => {
  sample.lib.catalog.login(hub.origin, hub.catalog.addToken('lin'), 'lin')
  await page.goto(sample.url)
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException('Denied', 'NotAllowedError'))
  })
  await page.getByRole('button', { name: '分享到团队' }).click()
  await page.getByRole('button', { name: '分享', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '已分享到团队' })
  const field = dialog.getByRole('textbox', { name: '团队链接' })
  const link = `${hub.origin}/a/night-review`
  await expect(field).toHaveValue(link)
  await expect(field).toBeFocused()
  expect(await field.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([
    0,
    link.length,
  ])
  const head = page.waitForResponse((r) => r.url().includes('/api/head?'))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  expect(await (await head).json()).toEqual({ moved: link })
  await expect(page.getByText('团队链接已复制')).toHaveCount(0)
  await dialog.getByRole('button', { name: '完成' }).click()
  await expect(page).toHaveURL(`${link}/v1`)
})

test('authorize this CLI, preview a share, then move the history without losing in-page notes', async ({
  page,
  sample,
  hub,
}) => {
  const { origin } = hub
  const login = promisify(execFile)(process.execPath, ['dist/cli.js', 'login', origin, '--json'], {
    env: { ...process.env, FORCE_COLOR: undefined, ARTIFLUX_HOME: sample.lib.home, ARTIFLUX_AUTHOR: 'codex' },
  })
  try {
    const [prompt] = await once(login.child.stderr!, 'data')
    const code = String(prompt).match(/[A-Z]{4}-[A-Z]{4}/)![0]
    await page.goto(`${origin}/connect`)
    const token = hub.catalog.addToken('lin')
    await page.getByLabel('访问令牌').fill(token)
    await page.getByLabel('访问令牌').press('Enter')
    await page.getByLabel('终端中的授权码').fill(code)
    await page.context().clearCookies()
    await page.getByRole('button', { name: '确认授权' }).click()
    await page.getByLabel('访问令牌').fill(token)
    await page.getByLabel('访问令牌').press('Enter')
    await expect(page.getByLabel('终端中的授权码')).toHaveValue(code)
    await page.getByRole('button', { name: '确认授权' }).click()
    await expect(page.getByRole('status')).toContainText('已授权')
    expect(JSON.parse((await login).stdout)).toEqual({ url: origin, signed_as: 'lin/codex' })
    const [device] = sample.lib.catalog.remotes()
    expect(hub.catalog.holder(device.token, true)).toBeUndefined()

    sample.cli('annotate', sample.ref, 'review.md', '-m', '已提交')
    const local = `${sample.url}?file=index.html`
    const byId = `${sample.lib.origin}/a/${sample.lib.catalog.find('night-review').id}`
    const clean = await page.context().newPage()
    await clean.goto(`${byId}/v1?file=review.md`)
    await expect(clean).toHaveURL(`${sample.url}?file=review.md`)
    await expect(clean.locator('.prose h1')).toBeVisible()
    await page.bringToFront()
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.goto(local)
    await page.evaluate(() => navigator.clipboard.writeText('原文'))
    const decision = page.frameLocator('iframe').getByLabel('需要提亮')
    await decision.check()
    await page.getByRole('button', { name: /^标注 ·/ }).click()
    await page.getByLabel('直接写一条').fill('未提交')
    await page.getByLabel('直接写一条').press('Enter')
    await page.getByRole('button', { name: '分享到团队' }).click()
    const dialog = page.getByRole('dialog', { name: '分享到团队' })
    const submit = dialog.getByRole('button', { name: '分享', exact: true })
    await expect(submit).toBeEnabled()
    const address = dialog.getByText(new URL(origin).host, { exact: true })
    const layout = () => Promise.all([dialog.boundingBox(), address.boundingBox()])
    const initial = await layout()
    const other = hub.deliver(sample.dir, { name: 'night-review' })
    await submit.click()
    const field = dialog.getByLabel('新名称')
    await expect(field).toBeFocused()
    await expect(field).toHaveValue('night-review')
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('原文')
    expect(await layout()).toEqual(initial)
    await expect(submit).toBeDisabled()
    await field.fill('bad name')
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await expect(submit).toBeDisabled()
    await field.fill('rail-night')
    await expect(submit).toBeEnabled()
    expect(await layout()).toEqual(initial)
    await dialog.getByRole('button', { name: '分享范围' }).click()
    const team = `${origin}/a/rail-night`
    await expect(page.getByText(team)).toBeVisible()
    await expect(page.getByText('1 个版本 · 1 条标注 · 0 个页面结果')).toBeVisible()
    await page.keyboard.press('Escape')
    await submit.click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByText('团队链接已复制')).toBeVisible()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(team)
    await expect(page.getByRole('link', { name: '在新页面打开团队版本' })).toHaveAttribute(
      'href',
      `${team}/v1?file=index.html`,
    )
    await expect(page.getByRole('textbox', { name: '暂存标注 1' })).toHaveValue('未提交')
    await expect(page).toHaveURL(local)
    await expect(page.locator('iframe')).toHaveAttribute('title', 'Artifact')
    await expect(decision).toBeChecked()
    await page.getByRole('button', { name: '复制意见' }).click()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('未提交')
    expect(feedback(hub, 'rail-night').annotations.map((n) => n.text)).toEqual(['已提交'])
    expect(hub.catalog.find('night-review').id).toBe(other.id)
    await page.setViewportSize({ width: 390, height: 850 })
    await expect(page.getByRole('button', { name: /^提交/ })).toBeDisabled()
    await page.getByRole('button', { name: '收起标注' }).click()
    await expect(page.getByRole('button', { name: '分享到团队' })).toHaveCount(0)
    await clean.bringToFront()
    await clean.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(clean).toHaveURL(`${team}/v1?file=review.md`, { timeout: 8000 })
    await clean.close()
    const suffix = '/note@1?file=review.md&base=1&compare=2'
    const moved = await page.request.get(`${sample.lib.origin}/a/night-review${suffix}`, { maxRedirects: 0 })
    expect(moved.status()).toBe(302)
    expect(moved.headers().location).toBe(team + suffix)
    await page.goto(`${byId}/note@1`)
    await expect(page).toHaveURL(/\/a\/rail-night\/note@1/)
    await expect(page.locator('.thread')).toContainText('已提交')
    await expect(page.getByRole('button', { name: '复制团队链接' })).toBeVisible()
    hub.catalog.removeToken('lin')
    expect(hub.catalog.holder(device.token)).toBeUndefined()
  } finally {
    login.child.kill()
    await login.catch(() => {})
  }
})
