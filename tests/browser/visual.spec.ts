import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect, submitNote, test } from './fixtures.ts'

async function pixels(page: Page, file: string, points: [number, number][]) {
  const src = `data:image/png;base64,${readFileSync(file).toString('base64')}`
  return page.evaluate(
    async ({ src, points }) => {
      const image = new Image()
      image.src = src
      await image.decode()
      const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')!
      ctx.drawImage(image, 0, 0)
      return points.map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data])
    },
    { src, points },
  )
}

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
  await page.goto(`${sample.url}?view=index.html`)
  const el = page.frameLocator('[title=Artifact]').locator('article')
  const bytes = await crop(page, el)
  const [note] = sample.cli('annotate', sample.ref).annotations
  expect(note.positions[0]).toMatchObject({
    type: 'region',
    selector: '[aria-label="余票信息"]',
    context: { train: 'LH 028', passengers: 2 },
  })
  expect(note.positions[0]).not.toHaveProperty('quote')
  expect(note.screenshot?.width).toBeGreaterThan(260)
  expect(bytes.length).toBeGreaterThan(1000)
  expect(readFileSync(note.screenshot_file!)).toEqual(bytes)
  await el.evaluate(() => Reflect.get(window, 'artiflux').setContext(null))
  await page.getByRole('button', { name: /^标注( ·|$)/ }).click()
  await page.locator('.location').click()
  await expect(page.frameLocator('[title=Artifact]').locator('html > div[data-artiflux-overlay]')).toBeVisible()
  writeFileSync(join(sample.dir, 'style.css'), 'body {background:red}')
  sample.cli('deliver', sample.dir)
  const shot = sample.cli('show', note.note_ref)
  expect(readFileSync(shot.screenshot_file!)).toEqual(bytes)
  expect(readFileSync(shot.files![0].snapshot_file, 'utf8')).not.toContain('artiflux:pick')
  await page.evaluate(() => localStorage.setItem('--notes-width', '280'))
  await page.goto(shot.url)
  await expect(page.getByRole('img', { name: '标注截图' })).toBeVisible()
  const source = page.locator('.location')
  await expect(source).toContainText('框选区域')
  await expect(source.locator('.quote')).toHaveCount(0)
  expect(await source.evaluate((el) => el.scrollWidth === el.clientWidth)).toBe(true)
  expect(await source.locator('img').evaluate((el) => el.clientWidth > el.parentElement!.clientWidth / 2)).toBe(
    true,
  )
  const guest = page.frameLocator('[title=Artifact]')
  await expect(guest.locator('html>[data-artiflux-overlay]')).toBeVisible()
  await page.getByLabel('删除标注').click()
  await expect(page.getByRole('img', { name: '标注截图' })).toHaveCount(0)
  expect(
    (await page.request.get(new URL(`/api/screenshots/night-review/${note.id}`, sample.url).href)).status(),
  ).toBe(404)
})

async function pickDuringRedraw(page: Page, target: Locator) {
  // Intercept the redraw's fetch only after the iframe has loaded its own stylesheet.
  await expect(target).toBeVisible()
  await page.locator('.capsule').click()
  const blocked = Promise.withResolvers<void>()
  await page.route(
    '**/style.css',
    async (route) => {
      await blocked.promise
      await route.continue()
    },
    { times: 1 },
  )
  await Promise.all([page.waitForRequest('**/style.css'), target.click()])
  return blocked.resolve
}

test('repeated labels open immediately and keep the right row in each staged context image', async ({
  page,
  sample,
}) => {
  writeFileSync(
    join(sample.dir, 'index.html'),
    `
    <link rel="stylesheet" href="style.css">
    <button class="service"><b>LH 028</b><span id="first">42 分</span><b>20:57</b></button>
    <div class="service"><b>LH 032</b><button><span id="second">42 分</span></button><b>22:52</b></div>`,
  )
  writeFileSync(
    join(sample.dir, 'style.css'),
    `
    body { margin: 80px }
    button { border:0; padding:0; font:inherit; background:none }
    .service { display:flex; width:720px; height:96px; background:white; align-items:center; justify-content:space-between }
    b,span { display:block; width:80px; line-height:24px }
    b { border-left:12px solid red; border-right:12px solid blue }
    .service+.service b { border-left-color:lime }`,
  )
  const { url, ref } = sample.cli('deliver', sample.dir)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`${url}?view=index.html`)
  const guest = page.frameLocator('[title=Artifact]')
  const editor = page.getByLabel('标注意见')
  const resume = await pickDuringRedraw(page, guest.locator('#first'))
  await expect(editor).toBeFocused()
  await expect(page.locator('.composer blockquote')).toHaveText('42 分')
  await expect(page.locator('.composer .crop')).toHaveCount(0)
  await editor.fill('第一班')
  await page.getByRole('button', { name: '暂存并继续' }).click()
  await expect(editor).toHaveCount(0)
  await guest.locator('#second').click()
  await expect(editor).toBeFocused()
  resume()
  await editor.fill('第二班')
  await editor.press('Enter')
  await expect(editor).toHaveCount(0)
  await page.getByRole('button', { name: '标注', exact: true }).click()
  await expect(page.locator('.draft-note')).toHaveCount(2)
  await expect(page.locator('.draft-note blockquote')).toHaveText(['42 分', '42 分'])
  await expect(page.locator('.draft-note .crop')).toHaveCount(0)
  await page.locator('.remark').getByRole('button', { name: '提交 2' }).click()
  await expect(page.locator('.card')).toHaveCount(2)
  await expect(page.locator('.card .location .quote')).toHaveText(['42 分', '42 分'])
  await expect(page.locator('.card .crop')).toHaveCount(0)
  const notes = sample.cli('annotate', ref).annotations
  expect(notes.map((n) => n.text)).toEqual(['第一班', '第二班'])
  expect(notes[0].screenshot).toEqual(notes[1].screenshot)
  for (const [i, note] of notes.entries()) {
    const { width, height } = note.screenshot!
    const [left, right, outline] = await pixels(page, note.screenshot_file!, [
      [width / 2 - 354 * 2, height / 2],
      [width / 2 + 354 * 2, height / 2],
      [width / 2 - 43 * 2, height / 2],
    ])
    expect(left).toEqual(i === 0 ? [255, 0, 0, 255] : [0, 255, 0, 255])
    expect(right).toEqual([0, 0, 255, 255])
    expect(outline).not.toEqual([255, 255, 255, 255])
  }
})

test('the same small control brings the surrounding card or table row into the image', async ({
  page,
  sample,
}) => {
  writeFileSync(
    join(sample.dir, 'index.html'),
    `
    <style>
      body { margin:64px }
      div { width:340px; height:320px; border-block:20px solid; border-color:red blue blue;
        display:flex; flex-direction:column; justify-content:space-between; align-items:center }
      table { margin-top:32px; table-layout:fixed; width:1216px; border-spacing:0 }
      td { height:96px; text-align:center }
      td:first-child { background:red }
      td:last-child { background:blue }
    </style>
    <div>采购申请 <button>审核中</button> 财务部</div>
    <table><tr><td>出差申请</td><td><button>审核中</button></td><td>市场部</td></tr></table>`,
  )
  const { url, ref } = sample.cli('deliver', sample.dir)
  await page.setViewportSize({ width: 1500, height: 900 })
  await page.goto(`${url}?view=index.html`)
  const buttons = page.frameLocator('[title=Artifact]').getByRole('button', { name: '审核中' })
  await page.locator('.capsule').click()
  const editor = page.getByLabel('标注意见')
  for (const [i, message] of ['卡片', '表格'].entries()) {
    await buttons.nth(i).click()
    await editor.fill(message)
    if (i) await editor.press('Control+Enter')
    else await page.getByRole('button', { name: '暂存并继续' }).click()
    await expect(editor).toHaveCount(0)
  }
  const [card, row] = sample.cli('annotate', ref).annotations
  const bands = [
    [255, 0, 0, 255],
    [0, 0, 255, 255],
  ]
  const c = card.screenshot!,
    r = row.screenshot!
  expect(
    await pixels(page, card.screenshot_file!, [
      [c.width / 2, c.height / 2 - 340],
      [c.width / 2, c.height / 2 + 340],
    ]),
  ).toEqual(bands)
  expect(
    await pixels(page, row.screenshot_file!, [
      [100, r.height / 2],
      [r.width - 100, r.height / 2],
    ]),
  ).toEqual(bands)
})

test('element shots include overflow only when the target and group overlap', async ({ page, sample }) => {
  writeFileSync(
    join(sample.dir, 'index.html'),
    `
    <style>
      body { margin:120px }
      section { position:relative; width:600px; height:180px; background:blue }
      b { position:absolute; width:96px; height:40px; background:lime }
      #title { left:0; top:20px; margin-left:-3.5px }
      #badge { right:0; bottom:0; transform:translate(44px,12px) }
      #edge { left:100%; top:60px }
      #away { left:750px; top:300px }
    </style>
    <section>采购申请 <b id="title">标题</b> <b id="badge">角标</b>
      <b id="edge">贴边</b> <b id="away">悬浮</b></section>`,
  )
  const { url, ref } = sample.cli('deliver', sample.dir)
  await page.goto(`${url}?view=index.html`)
  await page.locator('.capsule').click()
  const editor = page.getByLabel('标注意见')
  for (const id of ['title', 'badge', 'edge', 'away']) {
    await page.frameLocator('[title=Artifact]').locator(`#${id}`).click()
    await editor.fill(id)
    if (id === 'title') await page.getByRole('button', { name: '暂存并继续' }).click()
    else await editor.press(id === 'away' ? 'Control+Enter' : 'Enter')
    await expect(editor).toHaveCount(0)
  }
  const notes = sample.cli('annotate', ref).annotations
  expect(notes.map((n) => n.screenshot)).toEqual([
    { width: 1271, height: 424 },
    { width: 1352, height: 448 },
    { width: 1024, height: 256 },
    { width: 1024, height: 256 },
  ])
  expect(
    await pixels(page, notes[1].screenshot_file!, [
      [64, 180],
      [1310, 406],
    ]),
  ).toEqual([
    [0, 0, 255, 255],
    [0, 255, 0, 255],
  ])
})

test('switching Views during a stalled capture still lets the reviewer submit the staged element', async ({
  page,
  sample,
}) => {
  await page.goto(`${sample.url}?view=index.html`)
  const resume = await pickDuringRedraw(page, page.frameLocator('[title=Artifact]').locator('#night-seat'))
  const editor = page.getByLabel('标注意见')
  await editor.fill('第一班余票')
  await page.getByRole('button', { name: '暂存并继续' }).click()
  await expect(editor).toHaveCount(0)
  await page.getByRole('button', { name: '验收说明' }).click()
  await expect(page.locator('iframe[title=Artifact]')).toHaveCount(0)
  resume()
  await page.getByRole('button', { name: '标注', exact: true }).click()
  await page.locator('.remark').getByRole('button', { name: '提交 1' }).click()
  await expect(page.locator('.card .location .quote')).toHaveText('余 8 张')
  const [note] = sample.cli('annotate', sample.ref).annotations
  expect(note.target).toBe('index.html')
  expect(note.positions[0]).toMatchObject({ type: 'element', selector: '#night-seat', quote: '余 8 张' })
  expect(note.screenshot).toBeUndefined()
})

test('clicking an inline SVG near a scrolled viewport edge captures the highlighted shape in context', async ({
  page,
  sample,
}) => {
  writeFileSync(
    join(sample.dir, 'index.html'),
    `
    <style>:root{--paper:#123456}body{margin:0;height:2000px;background:var(--paper)}svg{position:absolute;top:1200px;right:16px}</style>
    <main><svg width="32" height="32"><path fill="#f00" d="M0 0h32v32H0z"/></svg></main>`,
  )
  const { url, ref } = sample.cli('deliver', sample.dir)
  await page.setViewportSize({ width: 390, height: 740 })
  await page.goto(`${url}?view=index.html`)
  const path = page.frameLocator('[title=Artifact]').locator('svg path')
  await path.scrollIntoViewIfNeeded()
  await page.locator('.capsule').click()
  await path.click()
  await expect(page.locator('.composer-head')).toHaveText('页面元素')
  await expect(page.locator('.composer .crop,.composer blockquote')).toHaveCount(0)
  await page.getByLabel('标注意见').fill('看这里')
  await submitNote(page)
  await expect(page.getByLabel('标注意见')).toHaveCount(0)
  const [note] = sample.cli('annotate', ref).annotations
  expect(note.positions[0]).toMatchObject({ type: 'element', selector: expect.stringContaining('path:nth-child') })
  const { width, height } = note.screenshot!
  expect(width).toBeLessThanOrEqual(390 * 2)
  const [inside, outline, nearby] = await pixels(page, note.screenshot_file!, [
    [width - 32 * 2, height / 2],
    [width - 51 * 2, height / 2],
    [width - 80 * 2, height / 2],
  ])
  expect(inside).toEqual([255, 0, 0, 255])
  expect(nearby).toEqual([18, 52, 86, 255])
  expect(outline).not.toEqual(nearby)
})

test('a large CSS-scaled canvas keeps the clicked detail in the agent image', async ({ page, sample }) => {
  writeFileSync(
    join(sample.dir, 'index.html'),
    `
    <style>body{margin:0}canvas{width:1100px;height:640px}</style>
    <canvas width="2200" height="1280"></canvas>
    <script>
      const pen=document.querySelector('canvas').getContext('2d')
      pen.fillStyle='navy'
      pen.fillRect(0,0,2200,1280)
      pen.fillStyle='yellow'
      pen.fillRect(1472,692,16,16)
    </script>`,
  )
  const { url, ref } = sample.cli('deliver', sample.dir)
  await page.goto(`${url}?view=index.html`)
  await page.locator('.capsule').click()
  await page
    .frameLocator('[title=Artifact]')
    .locator('canvas')
    .click({ position: { x: 740, y: 350 } })
  await page.getByLabel('标注意见').fill('黄色的点')
  await submitNote(page)
  await expect(page.getByLabel('标注意见')).toHaveCount(0)
  const [note] = sample.cli('annotate', ref).annotations
  const { width, height } = note.screenshot!
  expect(width).toBeLessThanOrEqual(1280)
  expect(height).toBeLessThanOrEqual(800)
  const [detail, marker, surrounding] = await pixels(page, note.screenshot_file!, [
    [width / 2, height / 2],
    [width / 2 + 20, height / 2],
    [width / 2 + 40, height / 2],
  ])
  expect(detail).toEqual([255, 255, 0, 255])
  expect(surrounding).toEqual([0, 0, 128, 255])
  expect(marker).not.toEqual(surrounding)
})

test('a failed redraw is silent for an element and explicit for a manual crop', async ({ page, sample }) => {
  writeFileSync(
    join(sample.dir, 'index.html'),
    `
    <div></div><button id="seat">余 8 张</button>
    <script>document.querySelector('div').attachShadow({mode:'open'});artiflux.setContext({train:'LH 028'})</script>`,
  )
  const { url, ref } = sample.cli('deliver', sample.dir)
  await page.goto(`${url}?view=index.html`)
  await page.locator('.capsule').click()
  const seat = page.frameLocator('[title=Artifact]').getByRole('button')
  await seat.click()
  const warning = page.getByText('未能生成截图，将保留选区位置')
  await expect(page.locator('.composer blockquote')).toHaveText('余 8 张')
  await expect(warning).toHaveCount(0)
  await page.getByLabel('标注意见').fill('提亮')
  await submitNote(page)
  await expect(page.getByLabel('标注意见')).toHaveCount(0)
  const [note] = sample.cli('annotate', ref).annotations
  expect(note.positions[0]).toMatchObject({
    type: 'element',
    selector: '#seat',
    quote: '余 8 张',
    context: { train: 'LH 028' },
  })
  expect(note.screenshot).toBeUndefined()
  await page.locator('.capsule').click()
  const b = (await seat.boundingBox())!
  await page.mouse.move(b.x + 2, b.y + 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width - 2, b.y + b.height - 2)
  await page.mouse.up()
  await expect(warning).toBeVisible()
  await expect(page.locator('.composer blockquote,.composer .crop')).toHaveCount(0)
  await page.getByLabel('标注意见').fill('保留框选位置')
  await submitNote(page)
  await expect(page.getByLabel('标注意见')).toHaveCount(0)
  const region = sample.cli('annotate', ref).annotations.find((n) => n.text === '保留框选位置')!
  expect(region.positions[0]).toMatchObject({ type: 'region', selector: '#seat' })
  expect(region.screenshot).toBeUndefined()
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

test('HTML context is captured at pick time while highlights and pins follow the actual target', async ({
  page,
  sample,
}) => {
  writeFileSync(
    join(sample.dir, 'index.html'),
    '<button data-testid="title">选座</button><script>artiflux.setContext({train:"LH 032"})</script>',
  )
  const { url, ref } = sample.cli('deliver', sample.dir)
  await page.goto(`${url}?view=index.html`)
  const guest = page.frameLocator('[title=Artifact]')
  const el = guest.locator('[data-testid=title]')
  const highlight = guest.locator('html > div[data-artiflux-overlay]')
  await page.locator('.capsule').click()
  await el.click()
  const editor = page.getByLabel('标注意见')
  await expect(editor).toBeFocused()
  await el.evaluate(() => Reflect.get(window, 'artiflux').setContext({ train: 'LH 030' }))
  await expect(highlight).toBeVisible()
  await editor.fill('选座入口')
  await submitNote(page)
  await expect(editor).toHaveCount(0)
  const [note] = sample.cli('annotate', ref).annotations
  expect(note.positions[0]).toMatchObject({
    type: 'element',
    selector: '[data-testid="title"]',
    quote: '选座',
    context: { train: 'LH 032' },
  })
  expect(note.title).toBe('选票原型')
  expect(note.screenshot_file).toMatch(/\.png$/)
  await page.getByRole('button', { name: /^标注( ·|$)/ }).click()
  await page.getByLabel('显示标记').click()
  const pin = guest.locator('[data-artiflux-pin]')
  await expect(pin).toBeVisible()
  await page.locator('.opinion').click()
  await expect(highlight).toBeVisible()
  await el.evaluate(() => Reflect.get(window, 'artiflux').setContext(null))
  await expect(highlight).toBeVisible()
  await expect(pin).toBeVisible()
  await el.evaluate((button) => {
    button.textContent = '改签'
    window.dispatchEvent(new Event('resize'))
  })
  await expect(pin).toHaveCount(0)
  await expect(highlight).toHaveCount(0)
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
  await page.waitForResponse(
    async (r) => r.url().includes('/api/revision?') && (await r.text()).includes('another.md'),
  )
  await expect(ratio).toHaveText(zoom)
  writeFileSync(
    join(sample.dir, 'route.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="303" height="101"/>',
  )
  await expect(picture).toHaveJSProperty('naturalWidth', 303)
})
