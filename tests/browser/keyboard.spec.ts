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

test('mouse and arrow keys share one highlight and Enter picks that block', async ({ page, sample }) => {
  await page.goto(`${sample.url}?file=review.md`)
  const heading = page.locator('.prose h1')
  const paragraph = page.locator('.prose p').first()
  const rest = await heading.evaluate((el) => getComputedStyle(el).backgroundColor)
  await paragraph.hover()
  await page.keyboard.press('a')
  await expect(heading).toHaveCSS('background-color', rest)
  await expect(paragraph).not.toHaveCSS('background-color', rest)
  await page.keyboard.press('ArrowUp')
  await expect(heading).not.toHaveCSS('background-color', rest)
  await expect(paragraph).toHaveCSS('background-color', rest)
  await paragraph.hover({ position: { x: 10, y: 10 } })
  await expect(heading).toHaveCSS('background-color', rest)
  await expect(paragraph).not.toHaveCSS('background-color', rest)
  await page.keyboard.press('Enter')
  await expect(page.locator('.composer .between')).toHaveText('L3')
})

test('A toggles marking outside the editor', async ({ page, sample }) => {
  await page.goto(`${sample.url}?file=review.md`)
  const mark = page.locator('.capsule')
  await expect(page.locator('.prose h1')).toBeVisible()
  await page.keyboard.press('a')
  await expect(mark).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('a')
  await expect(mark).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('a')
  await page.keyboard.press('Enter')
  const field = page.getByLabel('标注意见')
  await expect(field).toBeFocused()
  await page.keyboard.press('a')
  await expect(field).toHaveValue('a')
})

test('Escape leaves the capsule and a dismissed menu trigger at rest without losing focus', async ({
  page,
  sample,
}) => {
  await page.goto(`${sample.url}?file=review.md`)
  const capsule = page.locator('.capsule')
  await capsule.click()
  await expect(capsule).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(capsule).toHaveAttribute('aria-pressed', 'false')
  await expect(capsule).toBeFocused()
  await expect(capsule).toHaveCSS('outline-style', 'none')

  const trigger = page.getByRole('button', { name: '文件操作' })
  const rest = await trigger.evaluate((el) => getComputedStyle(el).backgroundColor)
  await trigger.click()
  await page.mouse.move(0, 0)
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: '下载原文件' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await expect(trigger).toHaveCSS('outline-style', 'none')
  await expect(trigger).toHaveCSS('background-color', rest)
  await page.keyboard.press('Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(trigger).toBeFocused()
  await expect(trigger).not.toHaveCSS('background-color', rest)
})

test('Escape leaves the reader unframed and clears the keyboard selection', async ({ page, sample }) => {
  await page.goto(`${sample.url}?file=review.md`)
  const reader = page.locator('.reader')
  await reader.click({ position: { x: 8, y: 8 } })
  await page.keyboard.press('Escape')
  await expect(reader).toBeFocused()
  await expect(reader).toHaveCSS('outline-style', 'none')
  const heading = page.locator('.prose h1')
  const rest = await heading.evaluate((el) => getComputedStyle(el).backgroundColor)
  await page.keyboard.press('a')
  await expect(heading).toBeFocused()
  await expect(heading).toHaveCSS('outline-style', 'none')
  await expect(heading).not.toHaveCSS('background-color', rest)
  await page.keyboard.press('Escape')
  await expect(heading).toHaveCSS('background-color', rest)
  await page.getByRole('button', { name: '标注', exact: true }).click()
  const discussion = page.getByRole('tabpanel')
  await discussion.focus()
  await page.keyboard.press('Escape')
  await expect(discussion).toHaveCSS('outline-style', 'none')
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
