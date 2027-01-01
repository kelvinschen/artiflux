import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect, submitNote, test } from './fixtures.ts'

async function crop(page: Page, element: Locator) {
  await page.locator('.capsule').click()
  const b = (await element.boundingBox())!
  await page.mouse.move(b.x + b.width * 0.23, b.y + b.height * 0.2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width * 0.77, b.y + b.height * 0.72, { steps: 8 })
  await page.mouse.up()
  const image = page.locator('.composer .crop')
  await expect(image).toBeVisible()
  const src = (await image.getAttribute('src'))!
  const field = page.getByLabel('标注意见')
  await field.fill('核对画面')
  await submitNote(page)
  await expect(field).toHaveCount(0)
  return Buffer.from(src.split(',')[1], 'base64')
}

test('a sandbox crop uses the delivered stylesheet, stores a PNG, and reopens on the original commit', async ({
  page,
  sample,
}) => {
  await page.goto(sample.url)
  const el = page.frameLocator('[title=Artifact]').locator('article')
  const bytes = await crop(page, el)
  const [note] = sample.cli('annotate', sample.ref).annotations
  expect(note.positions[0]).toMatchObject({
    type: 'region',
    selector: '[aria-label="余票信息"]',
    context: { train: 'LH 028', passengers: 2 },
  })
  expect(note.screenshot?.width).toBeGreaterThan(260)
  expect(bytes.length).toBeGreaterThan(1000)
  writeFileSync(join(sample.dir, 'style.css'), 'body {background:red}')
  sample.cli('deliver', sample.dir)
  const shot = sample.cli('show', note.note_ref)
  expect(readFileSync(shot.screenshot_file!)).toEqual(bytes)
  expect(readFileSync(shot.files![0].snapshot_file, 'utf8')).not.toContain('artiflux:pick')
  await page.evaluate(() => localStorage.setItem('--notes-width', '280'))
  await page.goto(shot.url)
  await expect(page.locator('.shot img')).toBeVisible()
  await expect(page.locator('.shot .quote')).toContainText('LH 028')
  const source = page.locator('.shot')
  expect(await source.evaluate((el) => el.scrollWidth === el.clientWidth)).toBe(true)
  expect(await source.locator('.quote').evaluate((el) => el.clientWidth > el.parentElement!.clientWidth / 2)).toBe(
    true,
  )
  const guest = page.frameLocator('[title=Artifact]')
  await expect(guest.locator('html>[data-artiflux-overlay]')).toBeVisible()
  await page.getByLabel('删除标注').click()
  await expect(page.locator('.shot')).toHaveCount(0)
  expect(
    (await page.request.get(new URL(`/api/screenshots/night-review/${note.id}`, sample.url).href)).status(),
  ).toBe(404)
})

test('SVG and PNG retain pixels, zoom, point and rectangle positions', async ({ page, sample }) => {
  writeFileSync(
    join(sample.dir, 'poster.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 180" width="300" height="180"><rect width="300" height="180" fill="#90392d"/></svg>',
  )
  const one = sample.cli('deliver', sample.dir)
  for (const name of ['poster.svg', 'poster.png']) {
    const delivery = name.endsWith('.svg') ? one : sample.cli('deliver', sample.dir)
    await page.goto(`${delivery.url}?file=${name}`)
    const img = page.locator('.image-bounds img')
    await expect(img).toBeVisible()
    await page.getByLabel('原始尺寸').click()
    await page.getByLabel('放大').click()
    await expect(page.getByLabel('原始尺寸')).toHaveText('125%')
    const bytes = await crop(page, img)
    const [note] = sample.cli('annotate', delivery.ref).annotations
    expect(note.positions[0]).toMatchObject({ type: 'region' })
    const color = await page.evaluate(async (id) => {
      const image = await createImageBitmap(await (await fetch(`/api/screenshots/night-review/${id}`)).blob())
      const ctx = new OffscreenCanvas(1, 1).getContext('2d')!
      ctx.drawImage(image, 0, 0)
      return Array.from(ctx.getImageData(0, 0, 1, 1).data)
    }, note.id)
    expect(color).toEqual([144, 57, 45, 255])
    if (name.endsWith('svg')) writeFileSync(join(sample.dir, 'poster.png'), bytes)
    await page.locator('.capsule').click()
    await img.click()
    const field = page.getByLabel('标注意见')
    await field.fill('定位')
    await submitNote(page)
    await expect(field).toHaveCount(0)
    expect(sample.cli('annotate', delivery.ref).annotations.at(-1)?.positions[0].type).toBe('point')
  }
})

test('a stable semantic location checks the sample context even when rendered text is unchanged', async ({
  page,
  sample,
}) => {
  writeFileSync(
    join(sample.dir, 'index.html'),
    '<button data-testid="title">相同名称</button><script>artiflux?.setContext({sample:"A", prefs:{color:"dark",order:[1,2]}})</script>',
  )
  const two = sample.cli('deliver', sample.dir)
  await page.goto(two.url)
  const el = page.frameLocator('[title=Artifact]').getByRole('button')
  await page.locator('.capsule').click()
  await el.click()
  const editor = page.getByLabel('标注意见')
  await editor.fill('反馈 A')
  await submitNote(page)
  await expect(editor).toHaveCount(0)
  const [note] = sample.cli('annotate', two.ref).annotations
  expect(note.positions[0]).toMatchObject({ type: 'element', selector: '[data-testid="title"]' })
  await el.evaluate(() =>
    Reflect.get(window, 'artiflux').setContext({ prefs: { order: [1, 2], color: 'dark' }, sample: 'A' }),
  )
  await page.getByRole('button', { name: /^标注( ·|$)/ }).click()
  await page.locator('.opinion').click()
  await expect(page.frameLocator('[title=Artifact]').locator('[data-artiflux-overlay]')).toBeVisible()
  await expect(page.getByText('页面内容已变化，请核对原文')).toHaveCount(0)
  await el.evaluate(() => Reflect.get(window, 'artiflux').setContext({ sample: 'B' }))
  await page.locator('.opinion').click()
  await expect(page.getByText('页面内容已变化，请核对原文')).toBeVisible()
})

test('a draft picture keeps zoom on unrelated writes and refreshes when replaced', async ({ page, sample }) => {
  const { url } = sample.cli('preview', sample.dir)
  await page.goto(`${url}?file=route.svg`)
  const picture = page.locator('.picture img')
  await expect(picture).toHaveJSProperty('naturalWidth', 1120)
  const ratio = page.getByRole('button', { name: '原始尺寸' })
  const fit = await ratio.innerText()
  await page.getByRole('button', { name: '放大', exact: true }).click()
  await expect(ratio).not.toHaveText(fit)
  const zoom = await ratio.innerText()
  writeFileSync(join(sample.dir, 'another.md'), '# 另一份文档')
  await expect(page.getByRole('button', { name: '打开 another.md' })).toBeVisible()
  await expect(ratio).toHaveText(zoom)
  writeFileSync(
    join(sample.dir, 'route.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="303" height="101"/>',
  )
  await expect(picture).toHaveJSProperty('naturalWidth', 303)
})
test('the file highlight travels to a chosen file but stays on its row when a folder opens', async ({
  page,
  sample,
}) => {
  mkdirSync(join(sample.dir, 'data'))
  writeFileSync(join(sample.dir, 'data/seats.json'), '{}')
  const { url } = sample.cli('deliver', sample.dir)
  await page.goto(`${url}?file=style.css`)
  const current = page.locator('.rail [aria-current]')
  const travelling = () =>
    page.evaluate(() =>
      document
        .getAnimations()
        .map((a) => a.effect as KeyframeEffect)
        .filter((e) => e.pseudoElement === '::before' && e.target?.matches('.rail nav'))
        .map((e) => e.getTiming().duration),
    )
  await expect(current).toContainText('style.css')
  const top = (await current.boundingBox())!.y
  await page.locator('.rail summary', { hasText: 'data' }).click()
  expect(await travelling()).toEqual([])
  await expect.poll(async () => (await current.boundingBox())!.y).toBeGreaterThan(top + 30)
  await page.getByRole('button', { name: '打开 data/seats.json' }).click()
  expect(await travelling()).toEqual([360])
  await expect.poll(travelling).toEqual([])
})
test('searching the tree unfolds and marks matches in place, and opens the one it points at', async ({
  page,
  sample,
}) => {
  for (const dir of ['data', 'data/old', 'js']) mkdirSync(join(sample.dir, dir))
  for (const path of ['data/old/seats.json', 'data/fares.json', 'js/Seats.js'])
    writeFileSync(join(sample.dir, path), '{}')
  const { url } = sample.cli('deliver', sample.dir)
  await page.goto(`${url}?file=style.css`)
  const box = page.getByRole('searchbox', { name: '搜索文件' })
  const search = page.getByRole('button', { name: '搜索文件' })
  const row = (path: string) => page.getByRole('button', { name: `打开 ${path}` })
  const pointed = page.locator('[data-found]')
  // The reader opened this folder, so it is still open after the search.
  await page.locator('.rail summary', { hasText: 'js' }).click()
  await expect(box).toBeHidden()
  await search.click()
  await expect(box).toBeFocused()
  await box.fill('seats')
  await expect(page.locator('.rail mark')).toHaveText(['seats', 'Seats'])
  await expect(row('style.css')).toBeVisible()
  await expect(pointed).toContainText('data/old/seats.json')
  await expect(pointed).toBeInViewport()
  await box.press('ArrowDown')
  await expect(pointed).toContainText('js/Seats.js')
  await expect(page.locator('.find output')).toContainText('2/2')
  await box.press('ArrowDown')
  await box.press('Enter')
  await expect(row('data/old/seats.json')).toHaveAttribute('aria-current', 'true')
  await expect(box).toBeFocused()

  await box.fill('fares')
  await expect(pointed).toContainText('data/fares.json')
  await box.press('Escape')
  await expect(box).toBeHidden()
  await expect(search).toBeFocused()
  await expect(page.locator('.rail mark')).toHaveCount(0)
  await expect(row('js/Seats.js')).toBeVisible()
  await search.press('Enter')
  await expect(box).toHaveValue('')
  await box.fill('nothing like it')
  await expect(page.locator('.find output')).toHaveText('无匹配')

  // Over a small window the tree is a drawer.
  await page.setViewportSize({ width: 390, height: 780 })
  await expect(box).toBeHidden()
  await page.getByRole('button', { name: '展开文件栏' }).press('Enter')
  await expect(page.getByRole('button', { name: '收起文件栏' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(box).toBeHidden()
  await page.getByRole('button', { name: '展开文件栏' }).click()
  await search.click()
  await box.fill('review')
  await box.press('Enter')
  await expect(page).toHaveURL(/file=review\.md/)
  await expect(box).toBeHidden()
})
