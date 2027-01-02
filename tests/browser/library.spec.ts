import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from './fixtures.ts'

test('recent deliveries fade out and stay searchable, pinnable and recoverable in batches', async ({
  page,
  sample,
}) => {
  for (let i = 1; i <= 13; i++) {
    const name = `sketch-${i}`
    const dir = join(sample.dir, '..', name)
    mkdirSync(dir)
    writeFileSync(join(dir, 'index.md'), `# 方案 ${i}`)
    sample.lib.deliver(dir, { name, title: `原型 ${i}` })
  }
  await page.goto(sample.lib.origin)
  const rows = page.locator('.recent-item')
  await expect(rows).toHaveCount(12)
  await expect(rows.first()).toContainText('原型 13')
  const search = page.getByRole('searchbox')
  await search.fill('night-review')
  await expect(rows).toHaveCount(1)
  await expect(rows).toHaveAttribute('href', sample.url)
  await page.getByLabel('置顶 night-review').click()
  await expect(page.getByLabel('取消置顶 night-review')).toBeVisible()
  await search.clear()
  await expect(rows.first()).toContainText('night-review')
  await page.reload()
  await expect(rows.first()).toContainText('night-review')
  await page.getByText('查看全部交付').click()
  await expect(rows).toHaveCount(14)
  await page.getByLabel('排序 交付时间').click()
  await page.getByText('空间占用', { exact: true }).click()
  await expect(rows.first()).toContainText('KiB')
  await search.fill('原型')
  await expect(rows).toHaveCount(13)
  await page.getByText('选择', { exact: true }).click()
  const picks = page.getByRole('checkbox')
  await picks.first().click()
  await picks.nth(2).click({ modifiers: ['Shift'] })
  await expect(page.getByText('已选 3 份')).toBeVisible()
  await page.getByText('删除所选').click()
  await expect(page.getByText('已将 3 份作品移入回收站，30 天内可恢复')).toBeVisible()
  await expect(rows).toHaveCount(10)
  await page.getByRole('button', { name: '撤销' }).click()
  await expect(rows).toHaveCount(13)
  await page.getByLabel('删除 原型 1', { exact: true }).click()
  await expect(rows).toHaveCount(12)
  await page.getByRole('button', { name: '回收站' }).click()
  await expect(rows).toHaveCount(1)
  await page.getByLabel('恢复 原型 1').click()
  await expect(page.getByText('回收站为空')).toBeVisible()
  await page.goto(`${sample.url}/v1`)
  await expect(page.locator('.prose h1')).toContainText('周五晚班')
})

test('the work menu moves the entire artifact to the trash with one undo', async ({ page, sample }) => {
  const note = sample.cli('annotate', sample.ref, 'review.md:1', '-m', '请保留这条')
  await page.goto(sample.url)
  await page.getByLabel('作品操作').click()
  await page.getByRole('button', { name: '删除', exact: true }).click()
  await expect(page.getByText('已将 1 份作品移入回收站，30 天内可恢复')).toBeVisible()
  await expect(page).toHaveURL(new URL('/', sample.url).href)
  await expect(page.getByText(/还没有交付/)).toBeVisible()
  await page.getByRole('button', { name: '撤销' }).click()
  await expect(page.locator('.recent-item')).toHaveAttribute('href', sample.url)
  await page.goto(note.url)
  await expect(page.locator('.opinion')).toHaveText('请保留这条')
})
