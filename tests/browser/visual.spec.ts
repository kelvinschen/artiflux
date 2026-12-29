import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './fixtures.ts'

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
  await field.press('Enter')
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
    context: { sampleId: 'night-028' },
  })
  expect(note.screenshot?.width).toBeGreaterThan(260)
  expect(bytes.length).toBeGreaterThan(1000)
  writeFileSync(join(sample.dir, 'style.css'), 'body {background:red}')
  sample.cli('deliver', sample.dir)
  const shot = sample.cli('show', note.note_ref)
  expect(readFileSync(shot.screenshot_file!)).toEqual(bytes)
  expect(readFileSync(shot.files![0].snapshot_file, 'utf8')).not.toContain('artiflux:pick')
  await page.goto(shot.url)
  await expect(page.locator('.shot img')).toBeVisible()
  const guest = page.frameLocator('[title=Artifact]')
  await expect(guest.locator('html>[data-artiflux-overlay]')).toBeVisible()
  await page.getByLabel('删除标注').click()
  await expect(page.locator('.shot')).toHaveCount(0)
  expect((await page.request.get(new URL(`/api/screenshots/${note.id}`, sample.url).href)).status()).toBe(404)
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
      const image = await createImageBitmap(await (await fetch(`/api/screenshots/${id}`)).blob())
      const ctx = new OffscreenCanvas(1, 1).getContext('2d')!
      ctx.drawImage(image, 0, 0)
      return Array.from(ctx.getImageData(0, 0, 1, 1).data)
    }, note.id)
    expect(color).toEqual([144, 57, 45, 255])
    if (name.endsWith('svg')) writeFileSync(join(sample.dir, 'poster.png'), bytes)
    await img.click()
    const field = page.getByLabel('标注意见')
    await field.fill('定位')
    await field.press('Enter')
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
  await editor.press('Enter')
  await expect(editor).toHaveCount(0)
  const [note] = sample.cli('annotate', two.ref).annotations
  expect(note.positions[0]).toMatchObject({ type: 'element', selector: '[data-testid="title"]' })
  await el.evaluate(() =>
    Reflect.get(window, 'artiflux').setContext({ prefs: { order: [1, 2], color: 'dark' }, sample: 'A' }),
  )
  await page.getByRole('button', { name: '标注', exact: true }).click()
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
  const ratio = page.getByRole('button', { name: '原始尺寸', exact: true })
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
