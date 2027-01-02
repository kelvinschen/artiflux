import { cpSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test } from './fixtures.ts'

const gap = 10
type Point = [x: number, y: number]

test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: 'reduce' }))

/** Start marking the sample page at this window size. */
async function mark(page: Page, url: string, width: number, height: number) {
  await page.setViewportSize({ width, height })
  await page.goto(`${url}?view=index.html`)
  await expect(page.frameLocator('[title=Artifact]').locator('h1')).toBeVisible()
  await page.locator('.capsule').click()
}
const field = (page: Page) => page.getByLabel('标注意见')
async function edges(page: Page, selector = '.floating-editor') {
  const { x, y, width, height } = (await page.locator(selector).boundingBox())!
  return { left: x, top: y, right: x + width, bottom: y + height, middle: x + width / 2 }
}
/** Mark an area, and say where the editor opened. */
async function draw(page: Page, from: Point, to: Point) {
  await page.mouse.move(...from)
  await page.mouse.down()
  await page.mouse.move(...to, { steps: 5 })
  await page.mouse.up()
  await expect(field(page)).toBeFocused()
  const editor = await edges(page)
  await page.keyboard.press('Escape')
  await expect(field(page)).toHaveCount(0)
  return editor
}
function near(actual: number, expected: number) {
  expect(Math.abs(actual - expected), `${actual} is not ${expected}`).toBeLessThan(3)
}

test('the editor opens beside its selection, on the side where the pointer ended', async ({ page, sample }) => {
  await mark(page, sample.url, 1280, 800)

  const down = await draw(page, [600, 200], [700, 300])
  near(down.top, 300 + gap)
  near(down.middle, 700)

  const up = await draw(page, [700, 640], [600, 540])
  near(up.bottom, 540 - gap)
  near(up.middle, 600)

  // In a corner it changes sides and stays in the window.
  const corner = await draw(page, [1150, 600], [1240, 700])
  near(corner.bottom, 600 - gap)
  near(corner.right, 1280 - gap)

  // Neither above nor below has room, but the right side has.
  const beside = await draw(page, [500, 100], [700, 700])
  near(beside.left, 700 + gap)
  near(beside.bottom, 800 - gap)
})

test('without room on any side the editor covers as little as it can', async ({ page, sample }) => {
  await mark(page, sample.url, 390, 760)
  // Each ends where there is less room. Playwright's pointer does not reach frames in the last 90px.
  near((await draw(page, [40, 240], [350, 660])).top, gap)
  near((await draw(page, [350, 560], [40, 100])).bottom, 760 - gap)
})

test('a selection that fills the window keeps the editor at the pointer', async ({ page, sample }) => {
  await mark(page, sample.url, 1280, 800)
  await page
    .frameLocator('[title=Artifact]')
    .locator('body')
    .evaluate((body) => {
      body.innerHTML = '<div style="height: 4000px"></div>'
      scrollTo(0, 1000)
    })
  await page.mouse.move(600, 290)
  await page.mouse.click(600, 300)
  await expect(field(page)).toBeFocused()
  const editor = await edges(page)
  near(editor.top, 300 + gap)
  near(editor.middle, 600)
})

test('the editor of a video leaves the timeline free, also after the window shrinks', async ({ page, sample }) => {
  cpSync('tests/browser/two-colors.webm', join(sample.dir, 'colors.webm'))
  const { url } = sample.cli('deliver', sample.dir)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(`${url}?file=colors.webm`)
  await expect(page.getByLabel('播放位置')).toBeEnabled()
  await page.locator('.capsule').click()
  const video = await edges(page, 'video')
  await page.mouse.click(video.middle, video.bottom - 4)
  await expect(field(page)).toBeFocused()
  const clear = async () => (await edges(page, '.timeline')).top - (await edges(page)).bottom
  expect(await clear()).toBeGreaterThanOrEqual(gap - 1)
  await page.setViewportSize({ width: 900, height: 480 })
  await expect.poll(clear).toBeGreaterThanOrEqual(gap - 1)
})
