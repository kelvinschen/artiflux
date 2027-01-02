import { appendFileSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { annotate } from '../../src/app/annotations.ts'
import { expect, test } from './fixtures.ts'

test('one link opens the latest delivery without moving a reviewer writing on v1', async ({
  page,
  context,
  sample,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto(sample.url)
  await expect(page.locator('.prose h1')).toHaveText('湖畔快线 · 周五晚班评审')
  await expect(page).toHaveURL(sample.url)
  await page.locator('.talk').click()
  const draft = page.getByLabel('直接写一条')
  await draft.fill('补充两个人的总价')
  appendFileSync(join(sample.dir, 'review.md'), '\n\n总价为 84 元。')
  const next = sample.cli('deliver', sample.dir, '-m', '补充总价\n\n在换班规则里核对。')
  expect(next.url).toBe(sample.url)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.locator('.latest')).toContainText('v2')
  await expect(draft).toHaveValue('补充两个人的总价')
  await page.locator('.latest').click()
  await expect(page.getByText(/还有未提交的意见/)).toBeVisible()
  await draft.press('Control+Enter')
  await expect(page.locator('.opinion')).toHaveText('补充两个人的总价')
  expect(sample.cli('annotate', sample.ref).annotations[0]).toMatchObject({
    text: '补充两个人的总价',
    ref: sample.ref,
  })
  await page.getByLabel('切换版本 v1').click()
  await expect(page.locator('.version-entry')).toHaveCount(2)
  await expect(page.locator('.version-entry').first()).toContainText('补充总价')
  await page.getByLabel('v2 交付说明').click()
  await expect(page.getByText('在换班规则里核对。')).toBeVisible()
  await page.getByText('复制此版本链接').click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(`${sample.url}/v1`)
  const other = await context.newPage()
  await other.goto(next.url)
  await expect(other.locator('.version')).toHaveText('v2')
  await expect(other.getByText('总价为 84 元。')).toBeVisible()
  await other.goto(`${sample.url}/v1`)
  await expect(other.locator('.version')).toHaveText('v1')
  await other.getByLabel('作品操作').click()
  await other.getByRole('button', { name: '复制链接', exact: true }).click()
  await expect.poll(() => other.evaluate(() => navigator.clipboard.readText())).toBe(sample.url)
  await other.close()
  await expect(page).toHaveURL(sample.url)
  await page.reload()
  await expect(page.locator('.version')).toHaveText('v2')
})

test('the reader returns from a referenced CSV and a deleted v1 target to the paragraph in v2', async ({
  page,
  sample,
}) => {
  await page.setViewportSize({ width: 1250, height: 650 })
  await page.goto(sample.url)
  const link = page.getByRole('link', { name: '完整时刻表' })
  await link.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const before = await page.locator('.reader').evaluate((e) => e.scrollTop)
  expect(before).toBeGreaterThan(0)
  await link.click()
  await expect(page.locator('.file')).toHaveText('departures.csv')
  await page.locator('thead button').first().click()
  await page.getByRole('button', { name: '作品操作' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: '下载', exact: true }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('departures.csv')
  expect(readFileSync(await file.path())).toEqual(readFileSync(join(sample.dir, 'departures.csv')))
  await page.locator('.capsule').click()
  await page.locator('tbody td').first().click()
  await page.getByLabel('标注意见').fill('核对发车时间')
  await page.getByRole('button', { name: '提交', exact: true }).click()
  await expect(page.getByLabel('标注意见')).toHaveCount(0)
  await page.getByRole('button', { name: '返回 验收说明' }).click()
  await expect(page.locator('.prose h1')).toBeVisible()
  await expect.poll(() => page.locator('.reader').evaluate((e) => e.scrollTop)).toBe(before)
  const old = sample.cli('annotate', sample.ref).annotations[0]
  expect(old.target).toBe('departures.csv')
  unlinkSync(join(sample.dir, 'departures.csv'))
  const next = sample.cli('deliver', sample.dir)
  await page.goto(next.url)
  await page.locator('.talk').click()
  await expect(page.locator('.thread .source-line')).toContainText('departures.csv· v1')
  await expect(page.getByRole('button', { name: '按来源筛选' })).toHaveCount(0)
  await page.getByLabel('显示标记').click()
  await expect(page.locator('.pin')).toHaveCount(0)
  await page.locator('.thread .location').click()
  await expect(page.locator('.version')).toHaveText('v1')
  await expect(page.locator('.line-ink')).toBeVisible()
  await expect(page).toHaveURL(`${sample.url}/note@${old.id}`)
  await page.getByRole('button', { name: '返回 v2' }).click()
  await expect(page.locator('.version')).toHaveText('v2')
  await expect(page).toHaveURL(sample.url)
  await expect(page.locator('.prose h1')).toBeVisible()
  await page.goto(`${sample.url}/note@${old.id}`)
  await expect(page.locator('.line-ink')).toBeVisible()
  await page.getByRole('button', { name: '打开验收说明' }).click()
  await expect(page.locator('.prose h1')).toBeVisible()
})

test('version changes follow view paths even when the order and titles change', async ({ page, sample }) => {
  const config = join(sample.dir, 'artiflux.json')
  writeFileSync(
    config,
    JSON.stringify({
      views: [
        { title: '买票', path: 'index.html' },
        { title: '操作说明', path: 'review.md' },
      ],
    }),
  )
  const v2 = sample.cli('deliver', sample.dir)
  await page.goto(v2.url)
  const choices = page.getByRole('navigation', { name: '作品入口' })
  await expect(choices.getByRole('button')).toHaveText(['买票', '操作说明'])
  await choices.getByText('操作说明').click()
  await expect(page.locator('.prose h1')).toBeVisible()
  await choices.getByText('买票').click()
  await page.getByLabel('切换版本 v2').click()
  await page.getByText('核对票价').click()
  await expect(choices.getByRole('button', { name: '选票原型' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.frameLocator('iframe').getByText('没票了，怎么办？')).toBeVisible()
  await page.getByLabel('回到最新 v2').click()
  await expect(page).toHaveURL(`${v2.url}?view=index.html`)
  await expect(choices.getByRole('button', { name: '买票' })).toHaveAttribute('aria-pressed', 'true')
  writeFileSync(config, JSON.stringify({ views: [{ title: '仅说明', path: 'review.md' }] }))
  sample.cli('deliver', sample.dir)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.getByLabel('回到最新 v3').click()
  await expect(page.getByText('v3 没有入口「买票」')).toBeVisible()
  await page.getByRole('button', { name: '返回', exact: true }).click()
  await expect(page.locator('.version')).toHaveText('v2')
  await page.getByLabel('回到最新 v3').click()
  await page.getByText('打开仅说明').click()
  await expect(page.locator('.prose h1')).toBeVisible()
  await expect(choices).toHaveCount(0)
})
test('returning to latest resolves a newer delivery even if the prompt has not updated yet', async ({
  page,
  sample,
}) => {
  await page.goto(sample.url)
  await expect(page.locator('.version')).toHaveText('v1')
  appendFileSync(join(sample.dir, 'review.md'), '\n\n第二次交付')
  sample.cli('deliver', sample.dir)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.locator('.latest')).toContainText('v2')
  appendFileSync(join(sample.dir, 'review.md'), '\n\n第三次交付')
  sample.cli('deliver', sample.dir)
  await page.locator('.latest').click()
  await expect(page.locator('.version')).toHaveText('v3')
  await expect(page).toHaveURL(`${sample.url}?view=review.md`)
  await expect(page.getByText('第三次交付')).toBeVisible()
  await page.goBack()
  await expect(page.locator('.version')).toHaveText('v1')
  await page.goForward()
  await expect(page.locator('.version')).toHaveText('v3')
})
test('an older discussion opens in its original version and Back restores both reading positions', async ({
  page,
  sample,
}) => {
  await page.setViewportSize({ width: 1200, height: 600 })
  const { lib, dir, ref, url } = sample
  for (let i = 0; i < 9; i++) annotate(lib, { ref, target: 'review.md:5', message: `票价意见 ${i}` })
  await page.goto(url)
  await expect(page.locator('.version')).toHaveText('v1')
  writeFileSync(join(dir, 'index.html'), '<body style="height:4000px">新版票价</body>')
  const next = lib.deliver(dir)
  annotate(lib, { ref: next.ref, target: 'index.html', message: '只属于新版' })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.getByLabel('回到最新 v2').click()
  await expect(page.locator('.version')).toHaveText('v2')
  await page.getByRole('button', { name: '选票原型' }).click()
  await page.locator('.talk').click()
  const body = page.frameLocator('iframe').locator('body')
  await expect(body).toContainText('新版票价')
  await page.locator('.discussion').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  await body.evaluate(() => window.scrollTo(0, 1340))
  const source = page.locator('.thread').filter({ hasText: '票价意见 7' }).locator('.location')
  await source.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const panel = page.locator('.discussion')
  const y = await panel.evaluate((el) => el.scrollTop)
  expect(y).toBeGreaterThan(0)
  await source.click()
  await expect(page.locator('.version')).toHaveText('v1')
  await expect(page.locator('.line-ink')).toBeVisible()
  await expect(page.getByRole('heading', { name: '标注 9' })).toBeVisible()
  await page.getByRole('button', { name: '返回 v2' }).click()
  await expect(body).toContainText('新版票价')
  await expect.poll(() => body.evaluate(() => window.scrollY)).toBe(1340)
  await expect.poll(() => panel.evaluate((el) => el.scrollTop)).toBe(y)
})
