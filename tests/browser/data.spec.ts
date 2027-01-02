import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, submitNote, test } from './fixtures.ts'

test('CSV keeps the original record and physical lines through sort, search, multi-pick and reopen', async ({
  page,
  sample,
}) => {
  writeFileSync(join(sample.dir, 'scores.csv'), 'Name,Score\r\nB,1\r\n"Action\nPlan",7\r\nA,4\r\n')
  const { url, ref } = sample.cli('deliver', sample.dir)
  await page.goto(`${url}?file=scores.csv`)
  await page.getByRole('button', { name: 'Name', exact: true }).click()
  await expect(page.locator('tbody tr').first()).toHaveAttribute('data-record', '3')
  await page.getByRole('searchbox', { name: '筛选数据' }).fill('action')
  await page.locator('.capsule').click()
  const cells = page.locator('tbody td')
  await cells.first().click()
  await cells.last().click({ modifiers: ['Shift'] })
  const field = page.getByLabel('标注意见')
  await field.fill('确认结果')
  await submitNote(page)
  await expect(field).toHaveCount(0)
  const [note] = sample.cli('annotate', ref).annotations
  expect(note.positions).toMatchObject([
    { type: 'cell', row: 2, line: 3, end_line: 4, column: 0, column_name: 'Name', quote: 'Action\nPlan' },
    { type: 'cell', row: 2, line: 3, end_line: 4, column: 1, column_name: 'Score', quote: '7' },
  ])
  await page.getByRole('searchbox', { name: '筛选数据' }).fill('B')
  await page.getByRole('button', { name: /^标注( ·|$)/ }).click()
  await page.locator('.thread .excerpt').last().click()
  await expect(page.getByRole('searchbox', { name: '筛选数据' })).toHaveValue('')
  await expect(page.locator('.line-ink')).toBeVisible()
})

test('JSON pointer escaping, filtering, and navigation into a collapsed branch', async ({ page, sample }) => {
  writeFileSync(join(sample.dir, 'data.json'), JSON.stringify({ samples: [{ 'a~/b': 42 }, { 'a~/b': 9 }] }))
  const { url, ref } = sample.cli('deliver', sample.dir)
  await page.goto(`${url}?file=data.json`)
  await page.getByRole('searchbox', { name: '筛选数据' }).fill('42')
  await page.locator('.capsule').click()
  const leaf = page.locator('[data-pointer="/samples/0/a~0~1b"]')
  await leaf.click()
  const input = page.getByLabel('标注意见')
  await input.fill('重新核对')
  await submitNote(page)
  await expect(input).toHaveCount(0)
  expect(sample.cli('annotate', ref).annotations[0].positions).toEqual([
    { type: 'json', pointer: '/samples/0/a~0~1b', quote: '42' },
  ])
  await page.locator('summary[data-pointer="/samples"]').click()
  await expect(leaf).toBeHidden()
  await page.getByRole('button', { name: /^标注( ·|$)/ }).click()
  await page.locator('.opinion').click()
  await expect(leaf).toBeInViewport()
  await expect(page.locator('.line-ink')).toBeVisible()
})

test('draft data keeps its filter through sibling changes and filters JSON values without syntax', async ({
  page,
  sample,
}) => {
  const { url } = sample.cli('preview', sample.dir)
  await page.goto(`${url}?file=availability.json`)
  const search = page.getByRole('searchbox', { name: '筛选数据' })
  await search.fill(':')
  await expect(page.locator('.json [data-pointer]')).toHaveCount(0)
  await search.fill('028')
  const result = page.locator('.json [data-pointer="/trains/0/id"]')
  await expect(result).toContainText('LH 028')
  writeFileSync(join(sample.dir, 'additional.md'), '# 另一份文档')
  await page.waitForResponse(
    async (r) => r.url().includes('/api/revision?') && (await r.text()).includes('additional.md'),
  )
  await expect(search).toHaveValue('028')
  await expect(result).toBeVisible()
  writeFileSync(join(sample.dir, 'availability.json'), '{"updated": "new data"}')
  await expect(page.locator('.json')).toContainText('new data')
})
