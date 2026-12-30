import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from './fixtures.ts'

test('the keyboard alone can mark a page, a document and a picture', async ({ page, sample }) => {
  writeFileSync(join(sample.dir, 'index.html'), '<h1>余票</h1><p id="seat">余 8 张</p>')
  const { ref, url } = sample.cli('deliver', sample.dir)
  await page.goto(url)
  const guest = page.frameLocator('iframe[title=Artifact]')
  await expect(guest.locator('#seat')).toBeVisible()
  const field = page.getByLabel('标注意见')
  async function note(text: string) {
    await field.fill(text)
    await field.press('Enter')
    await expect(field).toHaveCount(0)
  }
  await page.keyboard.press('a')
  await expect(guest.locator('h1')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(guest.locator('#seat')).toBeFocused()
  await page.keyboard.press('Enter')
  await note('页面里的意见')
  // Marking goes on from the same place.
  await expect(guest.locator('#seat')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator('.capsule')).toHaveAttribute('aria-pressed', 'false')

  await page.goto(`${url}?file=review.md`)
  await expect(page.locator('.prose h1')).toBeVisible()
  await page.keyboard.press('a')
  await expect(page.locator('.prose h1')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await note('文档里的意见')
  await page.keyboard.press('Escape')

  await page.goto(`${url}?file=route.svg`)
  await expect(page.locator('.picture img')).toBeVisible()
  await page.keyboard.press('a')
  await expect(page.locator('.picture')).toBeFocused()
  await page.keyboard.press('Enter')
  await note('整张图的意见')

  const notes = sample.cli('annotate', ref).annotations
  expect(notes.map((n) => [n.text, n.target, n.positions[0]?.type])).toEqual([
    ['页面里的意见', 'index.html', 'element'],
    ['文档里的意见', 'review.md', 'markdown'],
    ['整张图的意见', 'route.svg', undefined],
  ])
  expect(notes[0].positions[0]).toMatchObject({ selector: '#seat' })
})

test('closing a side panel hands the focus to the control that reopens it', async ({ page, sample }) => {
  await page.goto(sample.url)
  await page.getByRole('button', { name: '收起文件栏' }).click()
  await expect(page.getByRole('button', { name: '展开文件栏' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: '收起文件栏' })).toBeFocused()
  const notes = page.getByRole('button', { name: /^标注( ·|$)/ })
  await notes.click()
  await page.getByRole('button', { name: '收起标注' }).click()
  await expect(notes).toBeFocused()
  await expect(page.locator('.notes')).toHaveCount(0)
})
