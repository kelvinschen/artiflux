import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect, submitNote, test } from './fixtures.ts'

/** Two seconds of a quiet tone that turns loud half way. */
function tone() {
  const rate = 8000
  const wav = Buffer.alloc(44 + rate * 4)
  wav.write('RIFF')
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(rate, 24)
  wav.writeUInt32LE(rate * 2, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(rate * 4, 40)
  for (let i = 0; i < rate * 2; i++)
    wav.writeInt16LE(Math.round(Math.sin(i / 3) * (i < rate ? 2000 : 30000)), 44 + i * 2)
  return wav
}

async function click(page: Page, track: Locator, share: number) {
  const box = (await track.boundingBox())!
  await page.mouse.click(box.x + box.width * share, box.y + box.height / 2)
}

test('a video note keeps its frame, a sound note its moment or span, and both lead back there', async ({
  page,
  sample,
}) => {
  mkdirSync(join(sample.dir, 'media'))
  cpSync('tests/browser/two-colors.webm', join(sample.dir, 'media/colors.webm'))
  writeFileSync(join(sample.dir, 'media/tone.wav'), tone())
  writeFileSync(
    join(sample.dir, 'artiflux.json'),
    JSON.stringify({
      views: [
        { title: '视频', path: 'media/colors.webm' },
        { title: '声音', path: 'media/tone.wav' },
      ],
    }),
  )
  const { ref, url } = sample.cli('deliver', sample.dir)
  const field = page.getByLabel('标注意见')
  const position = page.getByLabel('播放位置')
  const track = page.locator('.track')
  async function note(text: string) {
    await field.fill(text)
    await submitNote(page)
    await expect(field).toHaveCount(0)
  }
  const last = () => sample.cli('annotate', ref).annotations.at(-1)!
  const color = (id: string) =>
    page.evaluate(async (id) => {
      const image = await createImageBitmap(await (await fetch(`/api/screenshots/night-review/${id}`)).blob())
      const ctx = new OffscreenCanvas(1, 1).getContext('2d')!
      ctx.drawImage(image, 0, 0)
      const [red, , blue] = ctx.getImageData(0, 0, 1, 1).data
      return red > blue ? 'red' : 'blue'
    }, id)

  await page.goto(`${url}?file=media/colors.webm`)
  await expect(position).toBeEnabled()
  await click(page, track, 0.75)
  await expect(position).toHaveAttribute('aria-valuetext', /^0:01\.[45]/)
  await expect(page.locator('video')).toHaveJSProperty('seeking', false)
  // The track has the focus now, and the shortcut still works.
  await page.keyboard.press('Escape')
  await expect(position).toBeFocused()
  await expect(track).toHaveCSS('outline-style', 'none')
  await page.keyboard.press('a')
  const video = (await page.locator('video').boundingBox())!
  await page.mouse.move(video.x + video.width * 0.25, video.y + video.height * 0.25)
  await page.mouse.down()
  await page.mouse.move(video.x + video.width * 0.75, video.y + video.height * 0.75, { steps: 4 })
  await page.mouse.up()
  await note('这一块')
  const region = last()
  expect(region.positions[0]).toMatchObject({ type: 'region', time: expect.closeTo(1.5, 1) })
  expect(region.positions[0]).not.toHaveProperty('end_time')
  expect(region.screenshot).toEqual({ width: 32, height: 18 })
  expect(await color(region.id)).toBe('blue')

  await click(page, track, 0.25)
  await expect(position).toHaveAttribute('aria-valuetext', /^0:00\.[45]/)
  await expect(page.locator('video')).toHaveJSProperty('seeking', false)
  await page.locator('.capsule').click()
  await page.locator('video').click()
  // Pulling the handle makes it last, without losing the words or the first frame.
  await field.fill('这一点')
  const handle = page.getByRole('slider', { name: '结束时刻' })
  const grip = (await handle.boundingBox())!
  const { width } = (await track.boundingBox())!
  await page.mouse.move(grip.x + 12, grip.y + 10)
  await page.mouse.down()
  await page.mouse.move(grip.x + 12 + width / 2, grip.y + 10, { steps: 4 })
  await page.mouse.up()
  await expect(handle).toHaveAttribute('aria-valuetext', /^0:01\.[45]/)
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('这一点')
  const end = async () => Number(await handle.getAttribute('aria-valuenow'))
  const pulled = await end()
  await handle.press('ArrowLeft')
  await expect.poll(end).toBeLessThan(pulled)
  await expect(handle).toBeFocused()
  expect(await handle.evaluate((el) => getComputedStyle(el, '::before').outlineStyle)).toBe('none')
  await submitNote(page)
  await expect(field).toHaveCount(0)
  expect(last().positions[0]).toMatchObject({
    type: 'point',
    time: expect.closeTo(0.5, 1),
    end_time: expect.closeTo(1.5, 1),
  })
  expect(last().screenshot).toEqual({ width: 64, height: 36 })
  expect(await color(last().id)).toBe('red')

  await page.getByRole('button', { name: '声音' }).click()
  await expect(position).toBeEnabled()
  await expect(page.locator('.track path')).toHaveAttribute('d', /^M0\.5/)
  await page.keyboard.press('a')
  await expect(position).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await note('这个时刻')
  expect(last().positions).toEqual([{ type: 'time', start: 0.1, end: 0.1 }])
  await page.locator('.capsule').click()
  const wave = (await track.boundingBox())!
  await page.mouse.move(wave.x + wave.width * 0.75, wave.y + 40)
  await page.mouse.down()
  await page.mouse.move(wave.x + wave.width * 0.5, wave.y + 40, { steps: 4 })
  await page.mouse.up()
  await note('这一段太响')
  const span = last()
  expect(span.positions).toEqual([{ type: 'time', start: expect.closeTo(1, 1), end: expect.closeTo(1.5, 1) }])
  await page.getByRole('button', { name: /^标注( ·|$)/ }).click()
  await page.getByText('这一块').click()
  await expect(position).toHaveAttribute('aria-valuetext', /^0:01\.[45]/)
  await expect(page.locator('.image-ink')).toBeVisible()
  await page.getByText('这一段太响').click()
  await expect(page.locator('.time-ink')).toBeVisible()
  await expect(position).toHaveAttribute('aria-valuetext', /^0:01\.0|^0:00\.9/)

  sample.cli('annotate', span.note_ref, '--resolve')
  await expect(page.getByRole('heading', { name: '标注 3' })).toBeVisible({ timeout: 9000 })
  await page.getByRole('button', { name: '按来源筛选' }).click()
  await page.locator('.options').getByRole('button', { name: /声音/ }).click()
  await expect(page.getByRole('heading', { name: '标注 1' })).toBeVisible()
  await expect(page.getByText('这个时刻')).toBeVisible()
})

test('the notes panel can be widened over the page, by mouse or keyboard, and remember it', async ({
  page,
  sample,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(sample.url)
  await page.getByRole('button', { name: /^标注( ·|$)/ }).click()
  const notes = page.getByRole('separator', { name: '调整标注栏宽度' })
  const width = async () => Math.round((await page.locator('.notes').boundingBox())!.width)
  await expect.poll(width).toBeGreaterThan(300)
  const before = await width()
  await notes.hover()
  const box = (await notes.boundingBox())!
  await page.mouse.move(box.x + 4, 400)
  await page.mouse.down()
  await page.mouse.move(box.x + 4 - 120, 400, { steps: 5 })
  await page.mouse.up()
  const wide = await width()
  expect(Math.abs(wide - before - 120)).toBeLessThan(6)
  await notes.press('ArrowRight')
  await expect.poll(width).toBe(wide - 16)
  await page.reload()
  await page.locator('.talk').click()
  await expect.poll(width).toBe(wide - 16)
  await notes.dblclick()
  await expect.poll(width).toBe(before)
})
