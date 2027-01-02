import { cpSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test } from './fixtures.ts'

const board = (page: Page, id: string) => page.locator(`[data-node="${id}"]`)
const frame = (page: Page, id: string) => board(page, id).frameLocator('iframe')
function samplePath() {
  const dir = test.info().outputPath('canvas')
  cpSync('examples/night-canvas', dir, { recursive: true })
  return dir
}

async function focusBoard(page: Page, id: string) {
  const node = board(page, id)
  await node.hover()
  await node.getByRole('button', { name: '聚焦画板' }).click()
  await expect(page.locator('.canvas')).toHaveAttribute('data-focused', id)
}

test('focus scales the live board, keeps its viewport and returns to the previous canvas position', async ({
  page,
  sample,
}) => {
  const { url } = sample.cli('deliver', samplePath(), '--name', 'rail')
  await page.goto(url)
  const family = frame(page, 'family')
  await family.locator('#plus').click()
  await page.getByRole('button', { name: '放大画布' }).click()
  await drag(page, { x: 60, y: 100 }, { x: 110, y: 132 })
  const origin = (await board(page, 'family').boundingBox())!
  await focusBoard(page, 'family')
  await expect(board(page, 'pair')).toBeHidden()
  await expect(page.locator('.canvas-zoom')).toHaveCount(0)
  const stage = (await page.locator('.canvas').boundingBox())!
  const position = () => board(page, 'family').boundingBox()
  await expect
    .poll(async () => {
      const r = (await position())!
      return r.x + r.width / 2
    })
    .toBeCloseTo(stage.x + stage.width / 2)
  const focused = (await position())!
  expect(focused.width).toBeGreaterThan(origin.width)
  expect(focused.width / focused.height).toBeCloseTo(360 / 528)
  expect(await family.locator('html').evaluate(() => [innerWidth, innerHeight])).toEqual([360, 528])
  await expect(family.locator('#count')).toHaveText('5')
  await family.locator('#plus').click()
  await page.mouse.wheel(0, 200)
  await expect(family.locator('#count')).toHaveText('6')
  expect(await position()).toEqual(focused)
  await page.keyboard.press('Escape')
  await expect.poll(position).toEqual(origin)
  await expect(family.locator('#count')).toHaveText('6')
  await expect(page).toHaveURL(url)
})

test('focused HTML keeps in-place links and annotations local, and Escape respects review controls', async ({
  page,
  sample,
}) => {
  const { url, ref } = sample.cli('deliver', samplePath(), '--name', 'rail')
  await page.goto(url)
  await focusBoard(page, 'pair')
  const pair = frame(page, 'pair')
  await pair.locator('#later').click()
  await pair.getByRole('button', { name: '1A' }).click()
  await page.keyboard.press('a')
  await expect(page.locator('.canvas')).toHaveAttribute('data-mark', 'true')
  await page.keyboard.press('Escape')
  await expect(page.locator('.canvas')).not.toHaveAttribute('data-mark')
  await expect(page.locator('.canvas')).toHaveAttribute('data-focused', 'pair')
  await mark(page)
  await pair.getByRole('button', { name: '1C' }).click()
  await submit(page, '窗边标识')
  expect(sample.cli('annotate', ref).annotations[0]).toMatchObject({
    target: 'index.canvas',
    positions: [{ type: 'element', quote: '1C', node: { id: 'pair', page: { path: 'seats.html' } } }],
  })
  await page.getByRole('button', { name: '返回画布' }).click()
  await expect(board(page, 'family')).toBeVisible()
  await expect(pair.locator('#chosen')).toHaveText('1A')
})

test('a focused crop stops at the HTML viewport and the menu consumes Escape first', async ({ page, sample }) => {
  const { url, ref } = sample.cli('deliver', samplePath(), '--name', 'rail')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(url)
  const pair = board(page, 'pair')
  await expect(frame(page, 'pair').locator('#later')).toBeVisible()
  await pair.getByRole('button', { name: '聚焦画板' }).press('Enter')
  await page.getByRole('button', { name: '作品操作' }).click()
  await expect(page.locator('.options .option')).toHaveText(['复制链接', '删除'])
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: '返回画布' })).toBeVisible()
  await mark(page)
  const { x, y } = (await pair.boundingBox())!
  await drag(page, { x: x + 110, y: y + 20 }, { x: x - 80, y: y + 76 })
  await expect(page.locator('.composer .crop')).toBeVisible()
  await submit(page, '车次边距')
  expect(sample.cli('annotate', ref).annotations[0].positions).toMatchObject([
    { type: 'region', node: { id: 'pair' }, rect: { x: 0 } },
  ])
  await page.keyboard.press('Escape')
  await expect(board(page, 'family')).toBeVisible()
})

test('switching Views resumes each canvas, including focus, while a direct link targets its own board', async ({
  page,
  sample,
}) => {
  const dir = samplePath()
  cpSync(join(dir, 'index.canvas'), join(dir, 'other.canvas'))
  writeFileSync(join(dir, 'report.md'), '[查看选座](index.canvas#seats)')
  writeFileSync(
    join(dir, 'artiflux.json'),
    JSON.stringify({
      views: [
        { path: 'index.canvas', title: '方案甲' },
        { path: 'other.canvas', title: '方案乙' },
        { path: 'report.md', title: '说明' },
      ],
    }),
  )
  const { url } = sample.cli('deliver', dir, '--name', 'rail')
  await page.goto(url)
  const choose = (name: string) => page.locator('.views-list').getByRole('button', { name }).click()
  const position = () => board(page, 'family').boundingBox()
  await expect(board(page, 'family')).toBeVisible()
  const initial = await position()
  await page.getByRole('button', { name: '放大画布' }).click()
  await drag(page, { x: 55, y: 98 }, { x: 92, y: 126 })
  const adjusted = await position()
  expect(adjusted).not.toEqual(initial)
  await choose('方案乙')
  await expect.poll(position).toEqual(initial)
  await focusBoard(page, 'colors')
  await choose('方案甲')
  await expect.poll(position).toEqual(adjusted)
  await choose('方案乙')
  await expect(page.locator('.canvas')).toHaveAttribute('data-focused', 'colors')
  await page.getByRole('button', { name: '返回画布' }).click()
  await expect.poll(position).toEqual(initial)
  await choose('说明')
  await page.getByRole('link', { name: '查看选座' }).click()
  await expect(page).toHaveURL(/#seats$/)
  await expect
    .poll(async () => {
      const r = (await board(page, 'seats').boundingBox())!
      return Math.round(r.x + r.width / 2)
    })
    .toBe(640)
})

test('touch focus on a narrow screen restores the overview after the toolbar resizes', async ({
  page,
  sample,
}) => {
  await page.setViewportSize({ width: 390, height: 815 })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true })
  const { url } = sample.cli('preview', samplePath())
  await page.goto(url)
  const art = board(page, 'colors')
  await expect(art.locator('img')).toBeVisible()
  await expect(page.getByRole('button', { name: /^画布缩放 / })).toBeInViewport({ ratio: 1 })
  await expect(page.locator('.dock')).toHaveCount(0)
  const position = () => art.boundingBox()
  const initial = (await position())!
  const enter = art.getByRole('button', { name: '聚焦画板' })
  await expect(enter).toHaveCSS('opacity', '1')
  await enter.click()
  await expect(board(page, 'pair')).toBeHidden()
  expect((await position())!.width).toBeGreaterThan(initial.width)
  await page.getByRole('button', { name: '返回画布' }).click()
  await expect.poll(position).toEqual(initial)
})

test('canvas zoom stays by the right edge without moving View or annotation controls', async ({
  page,
  sample,
}) => {
  const dir = samplePath()
  writeFileSync(
    join(dir, 'artiflux.json'),
    JSON.stringify({
      views: [
        { path: 'index.canvas', title: '方案对照' },
        { path: 'ticket.html', title: '改乘原型' },
        { path: 'seats.html', title: '选座原型' },
        { path: 'colors.svg', title: '配色方案' },
      ],
    }),
  )
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(sample.cli('deliver', dir, '--name', 'rail').url)
  const zoom = page.locator('.canvas-zoom')
  const dock = page.locator('.dock')
  const handle = page.locator('.dock-handle')
  await expect(page.getByRole('button', { name: '放大画布' })).toBeVisible()
  await expect(page.locator('.views-list .lucide-shapes')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const place = () =>
    page
      .locator('.views, .capsule')
      .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()))
  const start = await place()
  const stage = (await page.locator('.stage').boundingBox())!
  const right = (await zoom.boundingBox())!
  const center = (await dock.boundingBox())!
  expect(stage.x + stage.width - right.x - right.width).toBeCloseTo(12)
  expect(right.y + right.height / 2).toBeCloseTo(center.y + center.height / 2)
  expect(right.x).toBeGreaterThan(center.x + center.width)
  await focusBoard(page, 'pair')
  expect(await place()).toEqual(start)
  await page.locator('.views-list').getByText('改乘原型').click()
  await expect(zoom).toHaveCount(0)
  expect(await place()).toEqual(start)
  await page.locator('.views-list').getByText('方案对照').click()
  await page.getByRole('button', { name: '返回画布' }).click()
  await expect(zoom).toBeVisible()
  expect(await place()).toEqual(start)
  await handle.click()
  await expect(dock).toHaveAttribute('data-folded')
  expect(await zoom.boundingBox()).toEqual(right)
  await handle.click()
  const grip = (await handle.boundingBox())!
  await drag(page, { x: grip.x + 12, y: grip.y + 12 }, { x: right.x, y: grip.y + 12 })
  const moved = (await dock.boundingBox())!
  await expect(page.getByRole('button', { name: /^画布缩放 / })).toBeInViewport({ ratio: 1 })
  const raised = (await zoom.boundingBox())!
  expect(raised.y + raised.height).toBeLessThan(moved.y)
  await handle.press('Home')
  await expect.poll(() => zoom.boundingBox()).toEqual(right)

  await page.clock.install()
  await page.setViewportSize({ width: 650, height: 720 })
  await expect(page.locator('.views-list .lucide-shapes')).toBeHidden()
  const titles = page.locator('.views-list .truncate')
  await expect(titles).toHaveCount(4)
  expect(await titles.evaluateAll((labels) => labels.every((el) => el.scrollWidth <= el.clientWidth))).toBe(true)
  await page.getByRole('button', { name: /^画布缩放 / }).click()
  await page.clock.fastForward(4000)
  await expect(dock).toHaveAttribute('data-folded')
  await expect(page.getByRole('dialog', { name: '画布缩放' })).toBeVisible()
  await page.setViewportSize({ width: 1100, height: 720 })
  await expect(page.getByRole('dialog', { name: '画布缩放' })).toHaveCount(0)
  await expect(zoom.getByRole('button', { name: '放大画布' })).toBeVisible()
})

async function expectFoldedPair(page: Page) {
  const dock = page.locator('.dock')
  await expect(dock).toHaveAttribute('data-folded')
  const { y, height } = (await dock.boundingBox())!
  const circle = await page.locator('.canvas-zoom').evaluate((el) => {
    const face = getComputedStyle(el, '::before')
    return {
      y: el.getBoundingClientRect().y + Number.parseFloat(face.top),
      width: Number.parseFloat(face.width),
      height: Number.parseFloat(face.height),
    }
  })
  expect(circle).toEqual({ y, width: height, height })
}

test('idle zoom leaves only the percentage under the pointer and opens for hover or keyboard focus', async ({
  page,
  sample,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.clock.install()
  await page.goto(sample.cli('deliver', samplePath(), '--name', 'rail').url)
  const zoom = page.locator('.canvas-zoom')
  const fit = zoom.getByRole('button', { name: '查看全图' })
  const plus = zoom.getByRole('button', { name: '放大画布' })
  await expect(plus).toBeVisible()
  const initial = await fit.innerText()
  const full = (await zoom.boundingBox())!
  const circle = (await fit.boundingBox())!
  expect(circle.width).toEqual(circle.height)
  expect(full.width).toBeGreaterThan(circle.width)
  await page.clock.fastForward(4000)
  await expect.poll(() => zoom.boundingBox()).toEqual(circle)
  await expectFoldedPair(page)
  expect(
    await page.evaluate(({ x, y }) => !!document.elementFromPoint(x + 20, y + 20)?.closest('.canvas'), full),
  ).toBe(true)
  await zoom.hover()
  await expect.poll(() => zoom.boundingBox()).toEqual(full)
  expect(await fit.boundingBox()).toEqual(circle)
  await page.clock.fastForward(4000)
  await plus.click()
  await expect(fit).not.toHaveText(initial)
  await page.mouse.move(0, 0)
  await page.clock.fastForward(4000)
  await expect.poll(() => zoom.boundingBox()).toEqual(circle)
  await zoom.click()
  await expect(fit).toHaveText(initial)

  await page.mouse.move(0, 0)
  await page.clock.fastForward(4000)
  await expect.poll(() => zoom.boundingBox()).toEqual(circle)
  await page.locator('.dock-handle').focus()
  await page.keyboard.press('Tab')
  await expect(fit).toBeFocused()
  await page.keyboard.press('Tab')
  await page.clock.fastForward(4000)
  await expect(zoom.getByRole('button', { name: '缩小画布' })).toBeFocused()
})

test.describe('wide touch canvas', () => {
  test.use({ hasTouch: true })
  test('a tap wakes the zoom controls at the current scale and further taps postpone folding', async ({
    page,
    sample,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.clock.install()
    await page.goto(sample.cli('deliver', samplePath(), '--name', 'rail').url)
    const zoom = page.locator('.canvas-zoom')
    const plus = zoom.getByRole('button', { name: '放大画布' })
    const fit = zoom.getByRole('button', { name: '查看全图' })
    const initial = await fit.innerText()
    await plus.tap()
    await expect(fit).not.toHaveText(initial)
    const enlarged = await fit.innerText()
    await page.clock.fastForward(4000)
    await expect(zoom).toHaveAttribute('data-folded')
    await expectFoldedPair(page)
    await zoom.tap()
    await expect(plus).toBeVisible()
    await expect(fit).toHaveText(enlarged)
    await page.clock.fastForward(2500)
    await plus.tap()
    await page.clock.fastForward(1500)
    await expect(plus).toBeVisible()
    await fit.tap()
    await expect(fit).toHaveText(initial)
  })
})

test('canvas opens real HTML at its own size, moves to an exact node and goes back without resetting either page', async ({
  sample,
  page,
}) => {
  const { url } = sample.cli('deliver', samplePath(), '--name', 'rail')
  const loads: string[] = []
  page.on('request', (r) => {
    if (r.resourceType() === 'document') loads.push(r.url())
  })
  await page.goto(url)
  const pair = frame(page, 'pair'),
    family = frame(page, 'family'),
    seats = frame(page, 'seats')
  await expect(pair.locator('#count')).toHaveText('2')
  await expect(family.locator('#count')).toHaveText('4')
  await expect(page.locator('.views')).toHaveCount(0)
  await expect(board(page, 'colors').locator('img')).toBeVisible()
  await expect(page.locator('.group-label')).toHaveCount(3)
  await expect(pair.locator('html')).toHaveJSProperty('clientWidth', 360)
  const origin = await board(page, 'pair').boundingBox()
  await pair.locator('#plus').click()
  await expect(pair.locator('#total')).toHaveText('¥12')
  await expect(family.locator('#total')).toHaveText('¥16')
  await seats.getByRole('button', { name: '4C' }).click()
  await pair.getByRole('link', { name: '查看右侧选座方案' }).click()
  await expect(page).toHaveURL(/#seats$/)
  const stage = await page.locator('.canvas').boundingBox()
  await expect
    .poll(async () => {
      const r = (await board(page, 'seats').boundingBox())!
      return Math.round(r.x + r.width / 2)
    })
    .toBe(Math.round(stage!.x + stage!.width / 2))
  await expect(seats.locator('#chosen')).toHaveText('4C')
  await page.goBack()
  await expect.poll(() => board(page, 'pair').boundingBox()).toEqual(origin)
  await expect(pair.locator('#count')).toHaveText('3')
  await board(page, 'guide')
    .getByRole('link', { name: /四人方案/ })
    .click()
  await expect(page).toHaveURL(/#family$/)
  expect(loads).toHaveLength(4)
  await page.goBack()
  await pair.locator('#later').click()
  await expect(pair.locator('#chosen')).toBeVisible()
  await expect(seats.locator('#chosen')).toHaveText('4C')
  await expect(family.locator('#count')).toHaveText('4')
  await expect.poll(() => board(page, 'pair').boundingBox()).toEqual(origin)
  await pair.getByRole('button', { name: '1A' }).click()
  await pair.locator('#confirmSeat').click()
  await expect(pair.locator('#confirmSeat')).toHaveText('已确认 1A')
  expect(sample.cli('annotate', 'rail').results).toMatchObject([
    { target: 'seats.html', key: 'seat', payload: { seat: '1A' } },
  ])
})

test('draft shows a mixed board and switching views keeps the canvas as a single entry', async ({
  sample,
  page,
}) => {
  const dir = samplePath()
  writeFileSync(
    join(dir, 'artiflux.json'),
    JSON.stringify({
      views: [
        { path: 'index.canvas', title: '购票设计' },
        { path: 'ticket.html', title: '原型' },
      ],
    }),
  )
  const draft = sample.cli('preview', dir)
  await page.goto(draft.url)
  await expect(board(page, 'guide')).toContainText('夜行列车')
  const menu = page.getByRole('button', { name: '作品操作' })
  await expect(menu).toHaveCount(0)
  await expect(page.locator('.canvas-zoom')).toBeVisible()
  await expect(page.locator('.capsule')).toHaveCount(0)
  const { url } = sample.cli('deliver', dir, '--name', 'rail')
  await page.goto(url)
  await expect(page.locator('.canvas')).toBeVisible()
  await menu.click()
  await expect(page.locator('.options .option')).toHaveText(['复制链接', '删除'])
  await page.keyboard.press('Escape')
  await page.locator('.views-list').getByText('原型').click()
  await expect(page.locator('.canvas')).toHaveCount(0)
  await expect(page.locator('iframe')).toHaveCount(1)
  await menu.click()
  await expect(page.locator('.options .option')).toHaveText(['复制链接', '删除'])
  await page.keyboard.press('Escape')
  await page.locator('.views-list').getByText('购票设计').click()
  await expect(page.locator('iframe')).toHaveCount(3)
})

async function mark(page: Page) {
  const expand = page.getByRole('button', { name: '展开功能区' })
  if (await expand.isVisible()) await expand.click()
  await page.locator('.capsule').click()
  await expect(page.locator('.canvas')).toHaveAttribute('data-mark', 'true')
}

async function submit(page: Page, text: string) {
  const field = page.getByLabel('标注意见')
  await field.fill(text)
  await field.press('Control+Enter')
  await expect(field).toHaveCount(0)
}

test('two instances keep the selected node, current context, automatic PNG and original discussion after a new delivery', async ({
  page,
  sample,
}) => {
  const dir = samplePath()
  const { url, ref } = sample.cli('deliver', dir, '--name', 'rail', '--title', '购票设计')
  await page.goto(url)
  const pair = frame(page, 'pair')
  await pair.locator('#plus').click()
  await page.keyboard.press('a')
  await expect(page.locator('.canvas')).toHaveAttribute('data-mark', 'true')
  await pair.locator('#later').click()
  await expect(page.locator('.composer')).toContainText('改乘')
  await expect(page.locator('.composer .crop')).toHaveCount(0)
  await expect(pair.locator('#count')).toHaveText('3')
  await page.getByLabel('标注意见').fill('三人整单价')
  await page.getByRole('button', { name: '暂存并继续' }).click()
  await expect(page.locator('.composer')).toHaveCount(0)
  await frame(page, 'family').locator('#later').click()
  await submit(page, '四人整单价')
  const notes = sample.cli('annotate', ref).annotations
  expect(notes).toHaveLength(2)
  for (const [i, note] of notes.entries()) {
    expect(note.target).toBe('index.canvas')
    expect(note.title).toBe('购票设计')
    expect(note.positions).toMatchObject([
      {
        type: 'element',
        selector: '#later',
        node: {
          id: i ? 'family' : 'pair',
          file: 'ticket.html',
          subpath: i ? '#party-4' : '#party-2',
          width: 360,
          height: 528,
        },
        context: { passengers: i ? 4 : 3 },
      },
    ])
    expect(readFileSync(note.screenshot_file!).length).toBeGreaterThan(1000)
  }
  const shown = sample.cli('show', notes[1].note_ref)
  expect(shown.positions).toEqual(notes[1].positions)
  expect(shown.files?.map((f) => f.path)).toEqual(['index.canvas', 'ticket.html'])
  writeFileSync(join(dir, 'index.canvas'), '{"nodes":[]}')
  sample.cli('deliver', dir)
  await page.goto(url)
  await expect(page.locator('.canvas')).toContainText('画布为空')
  await page.goto(shown.url)
  await expect(frame(page, 'family').locator('[data-artiflux-overlay]')).toBeVisible()
  await expect(frame(page, 'pair').locator('[data-artiflux-overlay]')).toHaveCount(0)
  await expect(page.getByRole('img', { name: '标注截图' })).toHaveCount(0)
  // Focusing after following a link must not replay the note's earlier page.
  const family = frame(page, 'family')
  await family.locator('#later').click()
  await family.getByRole('button', { name: '1A' }).click()
  await focusBoard(page, 'family')
  await expect(board(page, 'pair')).toBeHidden()
  await expect(family.locator('#chosen')).toHaveText('1A')
  await page.keyboard.press('Escape')
  await expect(board(page, 'pair')).toBeVisible()
  await expect(family.locator('#chosen')).toHaveText('1A')
})

test('a note after an in-place link knows both the original board and the actual page', async ({
  page,
  sample,
}) => {
  const dir = samplePath()
  const ticket = join(dir, 'ticket.html')
  writeFileSync(
    ticket,
    readFileSync(ticket, 'utf8').replace('href="seats.html"', 'href="seats.html?car=3#window"'),
  )
  const { url, ref } = sample.cli('deliver', dir, '--name', 'rail')
  await page.goto(url)
  const pair = frame(page, 'pair')
  await pair.locator('#later').click()
  const seat = pair.getByRole('button', { name: '1A' })
  await seat.click()
  await expect(pair.locator('#chosen')).toHaveText('1A')
  await mark(page)
  await seat.click()
  await submit(page, '窗边')
  const [note] = sample.cli('annotate', ref).annotations
  expect(note.positions).toMatchObject([
    {
      type: 'element',
      quote: '1A',
      context: { train: 'LH 032', seat: '1A' },
      node: { id: 'pair', file: 'ticket.html', page: { path: 'seats.html', search: '?car=3', hash: 'window' } },
    },
  ])
  const shown = sample.cli('show', note.note_ref)
  expect(shown.files?.map((f) => f.path)).toEqual(['index.canvas', 'ticket.html', 'seats.html'])
  await page.goto(shown.url)
  await expect(pair.locator('#chosen')).toHaveText('待选')
  await expect(pair.locator('[data-artiflux-overlay]')).toBeVisible()
  await expect(frame(page, 'seats').locator('[data-artiflux-overlay]')).toHaveCount(0)
})

async function drag(page: Page, a: { x: number; y: number }, b: { x: number; y: number }) {
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(b.x, b.y, { steps: 8 })
  await page.mouse.up()
}

test('the dot grid moves with the canvas', async ({ page, sample }) => {
  const { url } = sample.cli('deliver', samplePath(), '--name', 'rail')
  await page.setViewportSize({ width: 1800, height: 960 })
  await page.goto(url)
  await expect(page.getByRole('button', { name: '查看全图' })).toHaveText('100%')
  // Compare the same strip of open space above the boards in this browser.
  const patch = (x: number, y: number) =>
    page.screenshot({ clip: { x, y, width: 64, height: 64 }, animations: 'disabled' })
  const before = await patch(280, 90)
  await drag(page, { x: 550, y: 122 }, { x: 557, y: 127 })
  expect(await patch(280, 90)).not.toEqual(before)
  expect(await patch(287, 95)).toEqual(before)
})

test('one clean PNG across a scaled HTML frame and an SVG in either direction, with world coordinates', async ({
  page,
  sample,
}) => {
  const { url, ref } = sample.cli('deliver', samplePath(), '--name', 'rail')
  await page.goto(url)
  await expect(frame(page, 'pair').locator('#later')).toBeVisible()
  await expect(board(page, 'colors').locator('img')).toBeVisible()
  const origin = (await board(page, 'pair').boundingBox())!
  const scale = origin.width / 360
  const from = { x: origin.x + scale * 250, y: origin.y + scale * 220 }
  const to = { x: origin.x - scale * 270, y: origin.y + scale * 45 }
  // Start on the keyboard in one frame, stage in a second, then drag from a third.
  await frame(page, 'seats').getByRole('button', { name: '4C' }).click()
  await page.keyboard.press('a')
  await expect(page.locator('.canvas')).toHaveAttribute('data-mark', 'true')
  await frame(page, 'family').locator('#later').click()
  await page.getByLabel('标注意见').fill('四人票')
  await page.getByRole('button', { name: '暂存并继续' }).click()
  await expect(page.locator('.composer')).toHaveCount(0)
  for (const reverse of [false, true]) {
    if (reverse) await mark(page)
    await drag(page, reverse ? to : from, reverse ? from : to)
    await expect(page.locator('.composer .crop')).toBeVisible()
    const pixels = await page.locator('.composer .crop').evaluate((img: HTMLImageElement) => {
      const ctx = new OffscreenCanvas(img.naturalWidth, img.naturalHeight).getContext('2d')!
      ctx.drawImage(img, 0, 0)
      return [
        [0.1, 0.7],
        [0.72, 0.3],
        [0.75, 0.65],
      ].map(([x, y]) => [...ctx.getImageData(img.naturalWidth * x, img.naturalHeight * y, 1, 1).data])
    })
    expect(pixels).toEqual([
      [251, 212, 116, 255],
      [20, 37, 63, 255],
      [255, 255, 255, 255],
    ])
    await submit(page, reverse ? '色板到网页' : '网页到色板')
  }
  const [staged, ...notes] = sample.cli('annotate', ref).annotations
  expect(staged.positions[0].node?.id).toBe('family')
  expect(notes).toHaveLength(2)
  for (const note of notes) {
    expect(note.target).toBe('index.canvas')
    expect(note.positions).toHaveLength(1)
    const p = note.positions[0]
    expect(p.type).toBe('canvas_region')
    if (p.type !== 'canvas_region') throw Error('Expected region')
    expect(Math.abs(p.rect.x + 270)).toBeLessThan(2)
    expect(Math.abs(p.rect.width - 520)).toBeLessThan(2)
    expect(p.nodes?.filter((n) => n.file).map((n) => n.id)).toEqual(['colors', 'pair'])
    expect(readFileSync(note.screenshot_file!).length).toBeGreaterThan(1000)
  }
  const shown = sample.cli('show', notes[0].note_ref)
  expect(shown.files?.map((f) => f.path)).toEqual(['index.canvas', 'colors.svg', 'ticket.html'])
  await page.goto(shown.url)
  await expect(page.getByRole('img', { name: '标注截图' }).first()).toBeVisible()
  await expect(page.locator('.canvas-selection')).toBeVisible()
})

test('wheel belongs to scrollable content, zoom stays under the pointer and temporary drags cross frames', async ({
  page,
  sample,
}) => {
  const dir = samplePath()
  writeFileSync(
    join(dir, 'ticket.html'),
    `<!doctype html><style>
    body{margin:0} main{overflow:auto;height:240px} p{margin:0;height:1200px;background:linear-gradient(teal,white)}
    </style><main><p>滚动范围</p></main><input aria-label="姓名"><a href="index.canvas#missing">缺失目标</a>`,
  )
  const { url } = sample.cli('deliver', dir, '--name', 'rail')
  await page.goto(url)
  const pair = frame(page, 'pair')
  await expect(pair.locator('main')).toBeVisible()
  const bounds = async () => (await board(page, 'pair').boundingBox())!
  const origin = await bounds()
  const x = origin.x + origin.width / 2,
    y = origin.y + 66
  await page.mouse.move(x, y)
  await page.mouse.wheel(0, 1500)
  await expect.poll(() => pair.locator('main').evaluate((el) => el.scrollTop)).toBe(960)
  await page.mouse.wheel(0, 150)
  await pair.locator('input').fill('a a')
  await pair.locator('input').press('a')
  await expect(page.locator('.canvas')).not.toHaveAttribute('data-mark', 'true')
  await pair.getByRole('link').click()
  await expect(page.getByText(/找不到「missing」/)).toBeVisible()
  expect(await bounds()).toEqual(origin)
  await page.mouse.move(x, y)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -90)
  await page.keyboard.up('Control')
  await expect.poll(async () => (await bounds()).width).toBeGreaterThan(origin.width)
  const after = await bounds()
  expect(after.x + after.width / 2).toBeCloseTo(x, 0)
  expect(after.y + (after.height * 66) / origin.height).toBeCloseTo(y, 0)
  await expect(pair.locator('html')).toHaveJSProperty('clientWidth', 360)
  await page.mouse.move(x, y)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(x + 80, y + 12, { steps: 5 })
  await page.mouse.up({ button: 'middle' })
  await expect.poll(async () => Math.round((await bounds()).x - after.x)).toBe(80)
  await page.mouse.move(x, y + after.height * 0.62)
  await page.mouse.wheel(0, 42)
  await expect.poll(async () => Math.round((await bounds()).y - after.y)).toBe(-30)
  await mark(page)
  await page.locator('body').evaluate(() => {
    ;(document.activeElement as HTMLElement)?.blur()
  })
  const before = await bounds()
  await page.keyboard.down('Space')
  await drag(page, { x, y }, { x: x - 50, y: y + 64 })
  await page.keyboard.up('Space')
  await expect.poll(async () => Math.round((await bounds()).x - before.x)).toBe(-50)
  await expect(page.locator('.canvas')).toHaveAttribute('data-mark', 'true')
  await expect(page.locator('.composer')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.locator('.canvas')).not.toHaveAttribute('data-mark', 'true')
})

test('canvas blank space, a text node and an inner image crop have distinct locations', async ({
  page,
  sample,
}) => {
  const { url, ref } = sample.cli('deliver', samplePath(), '--name', 'rail')
  await page.goto(url)
  await expect(board(page, 'colors').locator('img')).toBeVisible()
  await mark(page)
  await page.locator('.canvas').click({ position: { x: 12, y: 15 } })
  await submit(page, '空白')
  await mark(page)
  await board(page, 'guide').getByRole('heading').click()
  await submit(page, '文字')
  await mark(page)
  const b = (await board(page, 'colors').boundingBox())!
  await drag(page, { x: b.x + 16, y: b.y + 12 }, { x: b.x + 111, y: b.y + 95 })
  await expect(page.locator('.composer .crop')).toBeVisible()
  await submit(page, '局部')
  const notes = sample.cli('annotate', ref).annotations
  expect(notes.map((n) => n.positions[0])).toMatchObject([
    { type: 'canvas_point' },
    { type: 'markdown', node: { id: 'guide' }, quote: '夜行列车' },
    { type: 'region', node: { id: 'colors', file: 'colors.svg' } },
  ])
  expect(notes[2].screenshot_file).toBeTruthy()
})

test('an HTML-only crop keeps its selector, but a failed mixed capture still accepts the whole region', async ({
  page,
  sample,
}) => {
  const { url, ref } = sample.cli('deliver', samplePath(), '--name', 'rail')
  await page.goto(url)
  await expect(frame(page, 'pair').locator('#later')).toBeVisible()
  const b = (await board(page, 'pair').boundingBox())!
  await mark(page)
  await drag(page, { x: b.x + 16, y: b.y + 22 }, { x: b.x + 151, y: b.y + 68 })
  await expect(page.locator('.composer .crop')).toBeVisible()
  await submit(page, '车次')
  await page.route('**/colors.svg', (route) => route.abort())
  await mark(page)
  const right = b.x + b.width
  await drag(page, { x: right - 80, y: b.y + 22 }, { x: right + 130, y: b.y + 78 })
  await expect(page.locator('.composer .crop')).toBeVisible()
  await submit(page, '两张网页')
  await page.route('**/night.css', (route) => route.abort())
  await mark(page)
  await drag(page, { x: b.x + 16, y: b.y + 22 }, { x: b.x - 130, y: b.y + 78 })
  await expect(page.locator('.composer')).toContainText('未能生成截图')
  await submit(page, '保留选区')
  const [a, both, bad] = sample.cli('annotate', ref).annotations
  expect(a.positions[0]).toMatchObject({
    type: 'region',
    node: { id: 'pair' },
    context: { passengers: 2 },
    selector: expect.any(String),
  })
  expect(a.screenshot_file).toBeTruthy()
  expect(both.screenshot_file).toBeTruthy()
  expect(both.positions[0]).toMatchObject({
    type: 'canvas_region',
    nodes: [{ id: 'journey' }, { id: 'pair' }, { id: 'family' }],
  })
  expect(bad.positions[0]).toMatchObject({ type: 'canvas_region' })
  expect(bad.screenshot_file).toBeUndefined()
})

test('live boards share local drafts, keep their sessions, and record native anchors without resetting the page', async ({
  sample,
  page,
}) => {
  const dir = samplePath()
  writeFileSync(
    join(dir, 'ticket.html'),
    `<!doctype html>
    <a href="#details">打开详情</a><input aria-label="姓名">
    <button id="details">详情</button><output></output><script>
    onstorage = e => document.querySelector('output').textContent = e.newValue ?? 'removed'
    </script>`,
  )
  const { url, ref } = sample.cli('deliver', dir, '--name', 'rail')
  await page.goto(url)
  const pair = frame(page, 'pair'),
    family = frame(page, 'family')
  await expect(family.locator('button')).toBeVisible()
  await pair.locator('input').fill('Lynn')
  await pair.locator('body').evaluate(() => {
    sessionStorage.private = 'pair'
    localStorage.draft = '24'
  })
  await expect(family.locator('output')).toHaveText('24')
  expect(
    await family.locator('body').evaluate(() => [localStorage.draft, sessionStorage.getItem('private')]),
  ).toEqual(['24', null])
  await family.locator('body').evaluate(() => localStorage.removeItem('draft'))
  await expect(pair.locator('output')).toHaveText('removed')
  await pair.locator('a').click()
  await expect(pair.locator('input')).toHaveValue('Lynn')
  expect(await pair.locator('body').evaluate(() => [sessionStorage.private, location.hash])).toEqual([
    'pair',
    '#details',
  ])
  await mark(page)
  await pair.locator('button').click()
  await submit(page, '详情状态')
  const [note] = sample.cli('annotate', ref).annotations
  expect(note.positions[0]).toMatchObject({
    node: { id: 'pair', subpath: '#party-2', page: { path: 'ticket.html', hash: 'details' } },
  })
  await page.goto(sample.cli('show', note.note_ref).url)
  await expect(pair.locator('[data-artiflux-overlay]')).toBeVisible()
  expect(await pair.locator('body').evaluate(() => location.hash)).toEqual('#details')
})

test('at 50%, 100% and 125% overlapping frames give one crop in the same world space and paint order', async ({
  sample,
  page,
}) => {
  const dir = samplePath()
  for (const color of ['red', 'lime'])
    writeFileSync(
      join(dir, `${color}.html`),
      `<!doctype html><style>body{margin:0;height:100vh;background:${color}}</style>`,
    )
  writeFileSync(
    join(dir, 'index.canvas'),
    JSON.stringify({
      nodes: ['red', 'lime'].map((id, i) => ({
        id,
        type: 'file',
        file: `${id}.html`,
        x: i * 160 - 180,
        y: -80,
        width: 220,
        height: 160,
      })),
    }),
  )
  const { url, ref } = sample.cli('deliver', dir, '--name', 'rail')
  await page.goto(url)
  const start = board(page, 'red')
  await expect(frame(page, 'red').locator('body')).toBeVisible()
  await expect(frame(page, 'lime').locator('body')).toBeVisible()
  await expect(page.getByRole('button', { name: '查看全图' })).toHaveText('100%')
  for (const scale of [1, 1.25, 0.5]) {
    await mark(page)
    if (scale === 1.25) await page.getByRole('button', { name: '放大画布' }).click()
    if (scale === 0.5) {
      await page.mouse.move(640, 350)
      await page.keyboard.down('Control')
      await page.mouse.wheel(0, Math.log(2.5) / 0.004)
      await page.keyboard.up('Control')
    }
    await expect.poll(async () => Math.round((await start.boundingBox())!.width)).toBe(220 * scale)
    const { x, y } = (await start.boundingBox())!
    await drag(page, { x: x + 40 * scale, y: y + 32 * scale }, { x: x + 320 * scale, y: y + 128 * scale })
    const image = page.locator('.composer .crop')
    await expect(image).toBeVisible()
    const pixels = await image.evaluate((img: HTMLImageElement) => {
      const ctx = new OffscreenCanvas(img.naturalWidth, img.naturalHeight).getContext('2d')!
      ctx.drawImage(img, 0, 0)
      // 50% is inside both frames. The second one must cover the first.
      return [0.1, 0.38, 0.5, 0.9].flatMap((x) => [
        ...ctx.getImageData(x * img.naturalWidth, img.naturalHeight / 2, 1, 1).data,
      ])
    })
    expect(pixels).toEqual([255, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255])
    await submit(page, `对比 ${scale}`)
  }
  const notes = sample.cli('annotate', ref).annotations
  expect(notes).toHaveLength(3)
  for (const { positions } of notes) {
    expect(positions).toMatchObject([{ type: 'canvas_region', nodes: [{ id: 'red' }, { id: 'lime' }] }])
    const pos = positions[0]
    if (pos.type !== 'canvas_region') throw new Error('Missing crop')
    for (const [key, value] of Object.entries({ x: -140, y: -48, width: 280, height: 96 })) {
      expect(Math.abs(pos.rect[key as keyof typeof pos.rect] - value)).toBeLessThan(2.1)
    }
  }
})

test('embedded media, data, and Markdown retain their native interactions and annotation locations', async ({
  sample,
  page,
}) => {
  const dir = samplePath()
  cpSync('tests/browser/two-colors.webm', join(dir, 'loop.webm'))
  writeFileSync(join(dir, 'costs.csv'), 'City,First,Second\nHangzhou,24,13\nNanjing,15,9')
  writeFileSync(join(dir, 'guide.md'), '# 设计目标\n\n定价规则\n\n[查看票价](costs.csv)')
  writeFileSync(
    join(dir, 'index.canvas'),
    JSON.stringify({
      nodes: ['loop.webm', 'costs.csv', 'guide.md'].map((file, i) => ({
        id: file.split('.')[0],
        type: 'file',
        file,
        x: i * 500,
        y: 0,
        width: 480,
        height: 360,
      })),
    }),
  )
  const { url, ref } = sample.cli('deliver', dir, '--name', 'rail')
  await page.goto(url)
  const video = page.locator('video')
  await expect(page.getByLabel('播放位置')).toBeEnabled()
  await expect(video).toHaveJSProperty('paused', true)
  const track = (await page.locator('.track').boundingBox())!
  await page.mouse.click(track.x + track.width * 0.75, track.y + track.height / 2)
  await expect(video).toHaveJSProperty('seeking', false)
  const time = await video.evaluate((v: HTMLVideoElement) => v.currentTime)
  await focusBoard(page, 'loop')
  await mark(page)
  await video.click()
  await submit(page, '这一帧')
  await page.getByRole('button', { name: '返回画布' }).click()
  await expect(video).toHaveJSProperty('currentTime', time)
  await mark(page)
  await board(page, 'costs').getByRole('cell', { name: '24' }).click()
  await submit(page, '票价')
  await mark(page)
  await board(page, 'guide').getByText('定价规则').click()
  await submit(page, '规则')
  const notes = sample.cli('annotate', ref).annotations
  expect(notes.map((n) => n.positions[0])).toMatchObject([
    { type: 'point', node: { id: 'loop', file: 'loop.webm' }, time: expect.closeTo(1.5, 1) },
    { type: 'cell', node: { id: 'costs', file: 'costs.csv' }, line: 2, quote: '24' },
    { type: 'markdown', node: { id: 'guide', file: 'guide.md' }, line: 3, quote: '定价规则' },
  ])
  expect(notes[0].screenshot_file).toBeTruthy()
  await board(page, 'guide').getByRole('link').click()
  await expect(board(page, 'guide').getByRole('cell', { name: '24' })).toBeVisible()
  await expect(board(page, 'costs').getByRole('cell', { name: '24' })).toBeVisible()
  await page.goto(sample.cli('show', notes[1].note_ref).url)
  await expect(board(page, 'costs').locator('.line-ink')).toBeVisible()
})

test('Markdown images in canvas text and file nodes link to their originals within the same board', async ({
  page,
  sample,
}) => {
  const dir = samplePath()
  mkdirSync(join(dir, 'notes'))
  writeFileSync(join(dir, 'notes/guide.md'), '![示意图](../colors.svg)')
  writeFileSync(
    join(dir, 'index.canvas'),
    JSON.stringify({
      nodes: [
        { id: 'inline', type: 'text', text: '![色板](colors.svg)', x: 0, y: 0, width: 420, height: 390 },
        { id: 'doc', type: 'file', file: 'notes/guide.md', x: 460, y: 0, width: 420, height: 390 },
      ],
    }),
  )
  const { url, ref } = sample.cli('deliver', dir, '--name', 'rail')
  await page.goto(url)
  for (const id of ['inline', 'doc']) {
    await mark(page)
    await board(page, id).locator('.prose img').click()
    await submit(page, id)
  }
  const notes = sample.cli('annotate', ref).annotations
  expect(notes.map((n) => n.positions[0])).toMatchObject([
    { type: 'markdown_image', image: 'colors.svg', alt: '色板', node: { id: 'inline' } },
    { type: 'markdown_image', image: 'colors.svg', alt: '示意图', node: { id: 'doc', file: 'notes/guide.md' } },
  ])
  for (const note of notes) {
    expect(note.target).toBe('index.canvas')
    expect(note.screenshot).toBeUndefined()
  }
  const shown = sample.cli('show', notes[1].note_ref)
  expect(shown.files?.map((f) => f.path)).toEqual(['index.canvas', 'notes/guide.md', 'colors.svg'])
  await page.goto(shown.url)
  await expect(board(page, 'doc').locator('.line-ink')).toBeVisible()
  await expect(board(page, 'inline').locator('.line-ink')).toHaveCount(0)
})

test('touch pinch over HTML scales the canvas, leaving a narrow multi-view dock and the page operable', async ({
  page,
  sample,
}) => {
  const dir = samplePath()
  writeFileSync(
    join(dir, 'artiflux.json'),
    JSON.stringify({
      views: [
        { path: 'index.canvas', title: '完整的购票流程设计' },
        { path: 'ticket.html', title: '购票原型' },
      ],
    }),
  )
  await page.setViewportSize({ width: 320, height: 740 })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  const { url } = sample.cli('deliver', dir, '--name', 'rail')
  await page.goto(url)
  const pair = frame(page, 'pair')
  await expect(pair.locator('#count')).toHaveText('2')
  const origin = (await board(page, 'pair').boundingBox())!
  const x = origin.x + origin.width / 2,
    y = origin.y + origin.height / 2
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', distance: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: distance
        ? [
            { x: x - distance, y, id: 1 },
            { x: x + distance, y, id: 2 },
          ]
        : [],
    })
  await touch('touchStart', 10)
  for (const distance of [14, 19, 25, 32]) await touch('touchMove', distance)
  await touch('touchEnd', 0)
  await expect
    .poll(async () => Math.round((await board(page, 'pair').boundingBox())!.width))
    .toBe(Math.round(origin.width * 3.2))
  expect(await page.evaluate(() => visualViewport?.scale)).toBe(1)
  await expect(pair.locator('html')).toHaveJSProperty('clientWidth', 360)
  await pair.locator('#plus').click()
  await expect(pair.locator('#count')).toHaveText('3')
  const zoom = page.getByRole('button', { name: /^画布缩放 / })
  for (const button of [page.locator('.views-picker'), zoom, page.locator('.capsule')])
    await expect(button).toBeInViewport({ ratio: 1 })
  const dock = (await page.locator('.dock').boundingBox())!
  const badge = (await zoom.boundingBox())!
  expect(badge.width).toBe(badge.height)
  expect(badge.x).toBeGreaterThan(dock.x + dock.width)
  expect(badge.y + badge.height / 2).toBeCloseTo(dock.y + dock.height / 2)
  const percent = await zoom.innerText()
  await zoom.click()
  const popup = page.getByRole('dialog', { name: '画布缩放' })
  await expect(popup).toBeInViewport({ ratio: 1 })
  await page.getByRole('button', { name: '放大画布' }).click()
  await expect(zoom).not.toHaveText(percent)
  await page.getByRole('button', { name: '缩小画布' }).click()
  await expect(zoom).toHaveText(percent)
  await page.getByRole('button', { name: '查看全图' }).click()
  await expect(popup).toBeHidden()
  await expect.poll(() => board(page, 'pair').boundingBox()).toEqual(origin)
  await expect(pair.locator('#count')).toHaveText('3')
  await mark(page)
  await zoom.click()
  await page.keyboard.press('Escape')
  await expect(popup).toBeHidden()
  await expect(page.locator('.canvas')).toHaveAttribute('data-mark', 'true')
  await touch('touchStart', 10)
  await touch('touchMove', 20)
  await touch('touchEnd', 0)
  await expect
    .poll(async () => Math.round((await board(page, 'pair').boundingBox())!.width))
    .toBe(Math.round(origin.width * 2))
  await expect(page.locator('.composer')).toHaveCount(0)
})

test('nested canvases keep group labels, Markdown links, fixed page sizes and addressable Unicode nodes', async ({
  page,
  sample,
}) => {
  const dir = samplePath()
  const path = 'screens/flow.canvas'
  mkdirSync(join(dir, 'screens'))
  writeFileSync(join(dir, 'artiflux.json'), JSON.stringify({ views: [{ title: '设计规范', path }] }))
  writeFileSync(join(dir, 'from.html'), '<img src="broken.png"><a href="screens/flow.canvas#席位">下一步</a>')
  writeFileSync(
    join(dir, path),
    JSON.stringify({
      nodes: [
        {
          id: 'bg',
          type: 'group',
          label: '流程',
          color: '3',
          x: -80,
          y: -50,
          width: 980,
          height: 400,
        },
        { id: 'from', type: 'file', file: 'from.html', x: 0, y: 0, width: 260, height: 320 },
        { id: '席位', type: 'text', text: '[查看旅程](flow.canvas#from)', x: 600, y: 0, width: 240, height: 300 },
        {
          id: 'link',
          type: 'text',
          text: '[参考](https://example.org/guide)',
          x: 310,
          y: 230,
          width: 240,
          height: 80,
        },
      ],
    }),
  )
  const { url, ref } = sample.cli('deliver', dir, '--name', 'rail')
  await page.goto(url)
  const from = frame(page, 'from')
  await expect(board(page, 'bg').locator('.group-label')).toHaveText('流程')
  await expect(board(page, 'from').locator('.blocked')).toBeVisible()
  const viewSize = () => from.locator('html').evaluate(() => [innerWidth, innerHeight])
  expect(await viewSize()).toEqual([260, 320])
  await expect(board(page, 'link').getByRole('link')).toHaveAttribute('href', 'https://example.org/guide')
  await mark(page)
  await board(page, 'bg').getByText('流程').click()
  await submit(page, '分组')
  const [group] = sample.cli('annotate', ref).annotations
  expect(group.target).toBe(path)
  expect(group.positions[0]).toMatchObject({ type: 'canvas_point', node: { id: 'bg' } })
  expect(sample.cli('show', group.note_ref).files?.map((f) => f.path)).toEqual([path])
  await from.locator('a').click()
  await expect(page).toHaveURL(/#%E5%B8%AD%E4%BD%8D$/)
  await page.reload()
  const center = async (id: string) => {
    const bounds = (await board(page, id).boundingBox())!
    return Math.round(bounds.x + bounds.width / 2)
  }
  await expect(board(page, '席位')).toBeVisible()
  await expect.poll(() => center('席位')).toBe(640)
  await board(page, '席位').getByRole('link').click()
  await expect.poll(() => center('from')).toBe(640)
  expect(await viewSize()).toEqual([260, 320])
})

test('a live draft survives the removal and replacement of an in-place page', async ({ page, sample }) => {
  const dir = samplePath()
  const extra = join(dir, 'detail.html')
  writeFileSync(extra, '<p>第一稿</p>')
  writeFileSync(join(dir, 'ticket.html'), '<a href="detail.html">详情</a>')
  const { url } = sample.cli('preview', dir)
  await page.goto(url)
  const pair = frame(page, 'pair')
  await pair.getByRole('link').click()
  await expect(pair.locator('body')).toHaveText('第一稿')
  unlinkSync(extra)
  await expect(board(page, 'pair')).toContainText('工作稿中已没有此文件')
  await expect(frame(page, 'family').getByRole('link')).toBeVisible()
  writeFileSync(extra, '<p>第二稿</p>')
  await expect(pair.locator('body')).toHaveText('第二稿')
})

test('Escape abandons a live cross-board drag before leaving annotation mode', async ({ page, sample }) => {
  const { url } = sample.cli('deliver', samplePath(), '--name', 'rail')
  await page.goto(url)
  await expect(frame(page, 'pair').locator('#later')).toBeVisible()
  const b = (await board(page, 'pair').boundingBox())!
  await mark(page)
  for (const direction of [1, -1]) {
    await page.mouse.move(b.x + direction * 100, b.y + 10)
    await page.mouse.down()
    await page.mouse.move(b.x - direction * 100, b.y + 130, { steps: 6 })
    await expect(page.locator('.canvas-selection')).toBeVisible()
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect(page.locator('.canvas-selection')).toHaveCount(0)
    await expect(page.locator('.composer')).toHaveCount(0)
    await expect(page.locator('.canvas')).toHaveAttribute('data-mark', 'true', { timeout: 1500 })
  }
  await page.keyboard.press('Escape')
  await expect(page.locator('.canvas')).not.toHaveAttribute('data-mark', 'true')
})
