import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, plainText, submitNote, test } from './fixtures.ts'

async function drag(page: Page, from: string, to: string) {
  const a = (await page.locator(from).boundingBox())!,
    b = (await page.locator(to).boundingBox())!
  await page.mouse.move(a.x + 67, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + Math.min(150, b.width - 5), b.y + b.height / 2, { steps: 8 })
}

test('rendered prose, backward selection, shift multi-pick, line provenance and cross-file jump', async ({
  page,
  sample,
}) => {
  await page.goto(`${sample.url}?file=review.md`)
  await page.locator('.capsule').click()
  await drag(page, 'li:nth-child(3)', 'li:nth-child(1)')
  await expect(page.locator('.live-guide')).toBeVisible()
  const during = await page.evaluate(() => getSelection()?.toString().trim())
  await page.mouse.up()
  const editor = page.getByLabel('标注意见')
  await expect(editor).toBeFocused()
  // A focused textarea can still have no caret if the viewer cleared the document selection.
  expect(await page.evaluate(() => getSelection()?.rangeCount)).toBe(1)
  await expect(page.locator('.margin-ink')).toHaveCount(1)
  await expect(page.locator('.composer blockquote')).toHaveText(during!)
  await page.keyboard.insertText('一条意见')
  await page.locator('.prose h1').click({ modifiers: ['Shift'] })
  await expect(page.locator('.margin-ink')).toHaveCount(2)
  await expect(editor).toHaveValue('一条意见')
  await submitNote(page)
  await expect(editor).toHaveCount(0)
  const [note] = sample.cli('annotate', sample.ref).annotations
  expect(note.positions).toMatchObject([
    { type: 'markdown', line: 5, end_line: 7, quote: during },
    { type: 'markdown', line: 1, end_line: 1 },
  ])
  await page.getByRole('button', { name: '选票原型' }).click()
  await page.getByRole('button', { name: /^标注( ·|$)/ }).click()
  await page.locator('.thread .excerpt').last().click()
  await expect(page.locator('.margin-ink')).toBeVisible()
  await expect(page.locator('.prose h1')).toBeInViewport()
  await expect(page.locator('.pin')).toHaveCount(0)
  await page.getByLabel('显示标记').click()
  await expect(page.locator('.pin')).toHaveCount(2)
})

test('releasing Shift before the mouse keeps the exact text being added', async ({ page, sample }) => {
  await page.goto(`${sample.url}?file=review.md`)
  await page.locator('.capsule').click()
  await page.locator('.prose h1').click()
  const field = page.getByLabel('标注意见')
  await expect(field).toBeFocused()
  await page.keyboard.down('Shift')
  await expect(field).toBeHidden()
  await drag(page, '.prose > p:first-of-type', '.prose > p:first-of-type')
  const quote = await page.evaluate(() => getSelection()!.toString().trim())
  expect(quote).not.toBe('')
  await page.keyboard.up('Shift')
  await page.mouse.up()
  await expect(field).toBeFocused()
  await expect(page.locator('.composer blockquote').nth(1)).toHaveText(quote)
})

test('Markdown drags starting in the page margin open an anchored editor for the actual selection', async ({
  page,
  sample,
}) => {
  await page.goto(`${sample.url}?file=review.md`)
  const field = page.getByLabel('标注意见')
  const p = (await page.locator('.prose > p').first().boundingBox())!
  const li = (await page.locator('.prose li').last().boundingBox())!
  const x = p.x - 7,
    y = p.y + p.height / 2
  await page.locator('.capsule').click()
  await page.mouse.click(x, y)
  await expect(field).toHaveCount(0)
  await page.mouse.down()
  await page.mouse.move(li.x + 102, li.y + li.height / 2, { steps: 8 })
  const quote = await page.evaluate(() => getSelection()?.toString().trim())
  expect(quote).toContain('周五下班')
  expect(quote).toContain('核对余票')
  await page.mouse.up()
  await expect(field).toBeFocused()
  await expect(field).toBeInViewport()
  await expect(page.locator('.floating-editor blockquote')).toHaveText(quote!)
  await expect(page.locator('.margin-ink:not(.live-guide)')).toBeVisible()
  await field.fill('检查整段')
  await submitNote(page)
  await expect(field).toHaveCount(0)
  expect(sample.cli('annotate', sample.ref).annotations[0].positions).toMatchObject([
    { type: 'markdown', line: 3, end_line: 7, quote },
  ])
})

test('Markdown accepts drags from between blocks and link text with the sidebar open', async ({
  page,
  sample,
}) => {
  await page.goto(`${sample.url}?file=review.md`)
  await page.getByRole('button', { name: /^标注( ·|$)/ }).click()
  await page.locator('.capsule').click()
  const first = (await page.locator('.prose li').first().boundingBox())!
  const last = (await page.locator('.prose li').last().boundingBox())!
  const link = page.locator('.prose a').first()
  const a = (await link.boundingBox())!
  const field = page.getByLabel('标注意见')
  for (const [x, y] of [
    [first.x + 35, first.y - 4],
    [a.x + 20, a.y + a.height / 2],
  ]) {
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(last.x + 100, last.y + last.height / 2, { steps: 8 })
    const quote = await page.evaluate(() => getSelection()?.toString().trim())
    expect(quote).toContain('二等座')
    await page.mouse.up()
    await expect(field).toBeFocused()
    await expect(field).toBeInViewport()
    expect(await page.evaluate(() => getSelection()?.rangeCount)).toBe(1)
    await page.keyboard.insertText('直接输入')
    await expect(field).toHaveValue('直接输入')
    await expect(page.locator('.inline-editor blockquote')).toHaveText(quote!)
    await field.press('Escape')
    await expect(field).toHaveCount(0)
  }
  await page.keyboard.press('Escape')
  await link.click()
  await expect(page.locator('iframe[title=Artifact]')).toBeVisible()
})

test('plain text lines, sidebar input, lost acknowledgment and editing without duplicated notes', async ({
  page,
  sample,
}) => {
  const { ref, url } = plainText(sample)
  await page.goto(`${url}?file=timetable.txt`)
  await page.getByRole('button', { name: /^标注( ·|$)/ }).click()
  await page.locator('.capsule').click()
  await drag(page, '[data-source="8"]', '[data-source="3"]')
  await expect(page.locator('.line-ink')).toBeVisible()
  const before = await page.locator('.line-ink').boundingBox()
  await page.mouse.up()
  const field = page.getByRole('textbox', { name: '标注意见' })
  await expect(field).toBeFocused()
  await expect(page.locator('.notes .inline-editor')).toBeVisible()
  expect((await page.locator('.line-ink').boundingBox())!.height).toBeCloseTo(before!.height, 0)
  await page.keyboard.insertText('班次选区')
  await page.route(
    '**/api/complete',
    async (route) => {
      expect((await route.fetch()).ok()).toBeTruthy()
      await route.fulfill({ status: 503, json: { error: { code: 'FAILED', message: '连接中断' } } })
    },
    { times: 1 },
  )
  await submitNote(page)
  await expect(page.getByText('连接中断')).toBeVisible()
  await expect(field).toHaveValue('班次选区')
  await expect(page.locator('.line-ink')).toBeVisible()
  await page.getByRole('button', { name: '重试' }).click()
  await expect(field).toHaveCount(0)
  const notes = sample.cli('annotate', ref).annotations
  expect(notes).toHaveLength(1)
  expect(notes[0].positions).toMatchObject([
    {
      type: 'source',
      line: 3,
      end_line: 8,
      quote: readFileSync(join(sample.dir, 'timetable.txt'), 'utf8').split('\n').slice(2, 8).join('\n'),
    },
  ])
  await page.getByLabel('修改标注').click()
  const edit = page.getByPlaceholder('修改意见…')
  await edit.fill('新意见')
  await edit.press('Enter')
  await expect(page.locator('.opinion')).toHaveText('新意见')
  await page.getByLabel('删除标注').click()
  await expect(page.locator('.thread')).toHaveCount(0)
  expect(sample.cli('annotate', ref).annotations).toHaveLength(0)
})

test('Markdown preserves local assets, rendered quotes, tables, math and diagrams', async ({ page, sample }) => {
  writeFileSync(
    join(sample.dir, 'table.md'),
    '# 表格\n\n| 名称 | 结果 |\n|---|:---:|\n| 路线 | **正确** |\n\n$E=mc^2$\n\n```mermaid\ngraph LR\n A --> B\n```\n\n[验收](review.md)',
  )
  const delivered = sample.cli('deliver', sample.dir)
  await page.goto(`${delivered.url}?file=table.md`)
  await expect(page.locator('.math math')).toBeAttached()
  await expect(page.locator('img[alt="Mermaid"]')).toBeVisible()
  await page.locator('.capsule').click()
  await page.locator('td strong').click()
  const field = page.getByLabel('标注意见')
  await field.fill('结果')
  await submitNote(page)
  await expect(field).toHaveCount(0)
  expect(sample.cli('annotate', delivered.ref).annotations[0].positions).toMatchObject([
    { type: 'markdown', quote: '正确', line: 5, cell: { row: 1, column: 1, column_name: '结果' } },
  ])
  await page.getByText('验收', { exact: true }).click()
  await expect(page.locator('.prose h1')).toContainText('湖畔快线')
})

test('Markdown images keep the original file and center on deep links and repeat visits after diagrams load', async ({
  page,
  sample,
}) => {
  await page.goto(`${sample.url}?file=review.md`)
  const ticket = page.getByRole('img', { name: '夜间车票' })
  await page.locator('.capsule').click()
  await ticket.click()
  await expect(page.locator('.composer-head')).toContainText('图片 · 夜间车票')
  await expect(page.locator('.composer .crop')).toHaveCount(0)
  const field = page.getByLabel('标注意见')
  await field.fill('车票字太小')
  await field.press('Enter')
  await expect(field).toHaveCount(0)

  const [note] = sample.cli('annotate', sample.ref).annotations
  expect(note.target).toBe('review.md')
  expect(note.positions).toMatchObject([
    { type: 'markdown_image', image: 'route.svg', alt: '夜间车票', line: 46, column: 1 },
  ])
  expect(note.screenshot).toBeUndefined()
  const original = readFileSync(join(sample.dir, 'route.svg'))
  writeFileSync(join(sample.dir, 'route.svg'), '<svg/>')
  sample.cli('deliver', sample.dir)
  const shown = sample.cli('show', note.note_ref)
  expect(shown.ref).toBe(sample.ref)
  expect(shown.files?.map((f) => f.path)).toEqual(['review.md', 'route.svg'])
  expect(readFileSync(shown.files![1].snapshot_file).equals(original)).toBeTruthy()
  await page.goto(shown.url)
  const location = page.locator('.thread .location')
  await expect(location).toContainText('图片 · 夜间车票')
  const diagram = page.getByRole('img', { name: 'Mermaid' })
  await diagram.evaluate((img: HTMLImageElement) => img.decode())
  await ticket.evaluate((img: HTMLImageElement) => img.decode())
  const centered = () =>
    ticket.evaluate((img) => {
      const r = img.getBoundingClientRect()
      const reader = img.closest('.reader')!.getBoundingClientRect()
      return Math.abs((r.top + r.bottom - reader.top - reader.bottom) / 2)
    })
  await expect.poll(centered).toBeLessThan(2)
  await page.locator('.reader').evaluate((el) => {
    el.scrollTop = 0
  })
  await location.click()
  await expect.poll(centered).toBeLessThan(2)
  await expect(ticket).toBeInViewport({ ratio: 1 })

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(shown.url)
  await expect(ticket).toBeVisible()
  await expect(page.locator('.notes')).toHaveCount(0)
  await expect.poll(centered).toBeLessThan(2)
  await page.getByRole('button', { name: /^标注( ·|$)/ }).click()
  await expect(location).toContainText('图片 · 夜间车票')
  await location.click()
  await expect(page.locator('.notes')).toHaveCount(0)
  await expect.poll(centered).toBeLessThan(2)
})

test('same-line Markdown images use the selected occurrence, even in a link, and resolve relative paths', async ({
  page,
  sample,
}) => {
  mkdirSync(join(sample.dir, 'docs'))
  const image = '晚班 车.svg'
  writeFileSync(join(sample.dir, image), '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="45"/>')
  const text =
    '前文 ![首图][ticket] [![][ticket]](../index.html) 后文\n\n[ticket]: ../晚班%20车.svg?style=night#ticket'
  writeFileSync(join(sample.dir, 'docs/guide.md'), text)
  const { ref, url } = sample.cli('deliver', sample.dir)
  await page.goto(`${url}?file=docs/guide.md`)
  await page.locator('.capsule').click()
  const second = page.locator('.prose a img')
  await second.click()
  const field = page.getByLabel('标注意见')
  await expect(field).toBeFocused()
  await expect(page.locator('.composer-head')).toContainText('图片 · 晚班 车.svg')
  const mark = page.locator('.line-ink')
  await expect(mark).toBeVisible()
  expect(await mark.boundingBox()).toEqual(await second.boundingBox())
  await field.fill('第二张')
  await field.press('Enter')
  await expect(field).toHaveCount(0)
  const [note] = sample.cli('annotate', ref).annotations
  expect(note.positions).toMatchObject([
    { type: 'markdown_image', image, line: 1, column: text.indexOf('![]') + 1, alt: '' },
  ])
  const shown = sample.cli('show', note.note_ref)
  expect(shown.files?.map((f) => f.path)).toEqual(['docs/guide.md', image])
  await page.goto(shown.url)
  await expect(mark).toBeVisible()
  expect(await mark.boundingBox()).toEqual(await second.boundingBox())
  await page.getByLabel('显示标记').click()
  await expect(page.locator('.pin')).toHaveCount(1)
  await expect
    .poll(async () => (await page.locator('.pin').boundingBox())!.y)
    .toBeCloseTo((await second.boundingBox())!.y, 0)
})

test('a late Markdown image corrects the jump to text until the reader takes over', async ({ page, sample }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const paragraphs = Array.from({ length: 20 }, (_, i) => String(i + 1)).join('\n\n')
  writeFileSync(join(sample.dir, 'late.md'), `${paragraphs}\n\n![车票](route.svg)\n\n检查这里\n\n${paragraphs}`)
  const { ref } = sample.cli('deliver', sample.dir)
  const { url } = sample.cli('annotate', ref, 'late.md:43', '-m', '确认位置')
  const reader = page.locator('.reader')
  const target = reader.getByText('检查这里', { exact: true })
  const center = () =>
    target.evaluate((el) => {
      const r = el.getBoundingClientRect()
      const area = el.closest('.reader')!.getBoundingClientRect()
      return Math.abs((r.top + r.bottom - area.top - area.bottom) / 2)
    })
  for (const interrupt of [false, true]) {
    const release = Promise.withResolvers<void>()
    await page.route(
      '**/route.svg',
      async (route) => {
        await release.promise
        await route.continue()
      },
      { times: 1 },
    )
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await expect.poll(center).toBeLessThan(2)
    if (interrupt) {
      await reader.hover()
      await page.mouse.wheel(0, -2000)
      await expect.poll(() => reader.evaluate((el) => el.scrollTop)).toBe(0)
    }
    release.resolve()
    await page.getByRole('img', { name: '车票' }).evaluate((img: HTMLImageElement) => img.decode())
    await expect(page.locator('.line-ink')).toBeVisible()
    if (interrupt) {
      await expect(target).not.toBeInViewport()
      expect(await reader.evaluate((el) => el.scrollTop)).toBe(0)
    } else await expect.poll(center).toBeLessThan(2)
  }
})

test('keyboard treats a standalone Markdown image as one item and preserves its label when staged', async ({
  page,
  sample,
}) => {
  writeFileSync(join(sample.dir, 'guide.md'), '# 图文\n\n![夜间车票](route.svg)\n\n结束')
  const { url } = sample.cli('deliver', sample.dir)
  await page.goto(`${url}?file=guide.md`)
  const ticket = page.getByRole('img', { name: '夜间车票' })
  await expect(ticket).toBeVisible()
  await page.keyboard.press('a')
  await expect(page.locator('.prose h1')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(ticket).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByText('结束', { exact: true })).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Enter')
  await page.getByLabel('标注意见').fill('核对票面')
  await page.getByRole('button', { name: '暂存并继续' }).click()
  await page.getByRole('button', { name: /^标注( ·|$)/ }).click()
  await expect(page.locator('.draft-note')).toContainText('图片 · 夜间车票')
  await expect(page.locator('.draft-note img')).toHaveCount(0)
})

test('holding Shift uncovers the page for multiple picks and returns to the same caret', async ({
  page,
  sample,
}) => {
  const { url } = plainText(sample)
  await page.goto(`${url}?file=timetable.txt`)
  const line = page.locator('[data-source="3"]')
  await expect(line).toBeVisible()
  await page.locator('.capsule').click()
  await line.click()
  const field = page.getByLabel('标注意见')
  await expect(field).toBeFocused()
  await page.keyboard.insertText('不要失去内容')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  const editor = page.locator('.floating-editor')
  await expect(editor).toHaveCSS('opacity', '1')
  await page.keyboard.press('Shift')
  await expect(editor).toBeVisible()
  await expect(field).toBeFocused()
  await page.keyboard.down('Shift')
  await expect(editor).toBeHidden()
  await page.locator('[data-source="1"]').click()
  await page.locator('[data-source="2"]').click()
  await expect(page.locator('.line-ink')).toHaveCount(3)
  await expect(editor).toBeHidden()
  await page.keyboard.up('Shift')
  await expect(field).toBeFocused()
  await page.keyboard.insertText('输入')
  await expect(field).toHaveValue('不要失去输入内容')
  await submitNote(page)
  await expect(field).toHaveCount(0)
  await page.getByRole('button', { name: /^标注( ·|$)/ }).click()
  await page.locator('.opinion').click()
  await expect(page).toHaveURL(/note@/)
  await page.getByLabel('删除标注').click()
  await expect(page.locator('.thread')).toHaveCount(0)
  await expect(page).not.toHaveURL(/note@/)
  await expect(line).toBeVisible()
  await expect(page.getByText('找不到这条标注')).toHaveCount(0)
})

test('releasing outside the document commits the range and a single outside click just dismisses it', async ({
  page,
  sample,
}) => {
  await page.goto(`${sample.url}?file=review.md`)
  await page.locator('.capsule').click()
  const li = page.locator('li').last()
  const a = (await li.boundingBox())!
  await page.mouse.move(a.x + 90, a.y + 5)
  await page.mouse.down()
  await page.mouse.move(a.x + 130, 28, { steps: 7 })
  await page.mouse.up()
  await expect(page.locator('.live-guide')).toHaveCount(0)
  const field = page.getByLabel('标注意见')
  await expect(field).toBeFocused()
  await expect(page.locator('.composer blockquote')).not.toContainText('Artiflux')
  await page.locator('.toolbar h1').click()
  await expect(field).toHaveCount(0)
  await expect(page.locator('.prose h1')).toBeVisible()
  await expect(page.locator('.margin-ink')).toHaveCount(0)
  await page.locator('.prose h1').click()
  await expect(field).toBeFocused()
  await field.press('Escape')
  await expect(field).toHaveCount(0)
  expect(sample.cli('annotate', sample.ref).annotations).toEqual([])
})

test('the drag highlight hands off to the editor without losing a frame or changing the selected text', async ({
  page,
  sample,
}) => {
  await page.goto(`${sample.url}?file=review.md`)
  await page.locator('.capsule').click()
  await drag(page, 'li:nth-child(1)', 'li:nth-child(3)')
  await expect.poll(() => page.evaluate(() => CSS.highlights.has('drag'))).toBeTruthy()
  const samples = page.evaluate(async () => {
    const frames = []
    let highlighted = true
    while (frames.length < 16) {
      highlighted &&= CSS.highlights.has('drag') || CSS.highlights.has('review')
      const editor = document.querySelector('.floating-editor')
      if (editor) {
        const { left, top, width, height } = editor.getBoundingClientRect()
        frames.push({ left, top, width, height })
      }
      await new Promise(requestAnimationFrame)
    }
    return { highlighted, frames }
  })
  const selection = await page.evaluate(() => getSelection()?.toString().trim())
  await page.mouse.up()
  await expect(page.getByLabel('标注意见')).toBeFocused()
  await expect(page.locator('.composer blockquote')).toHaveText(selection!)
  const { highlighted, frames } = await samples
  expect(highlighted).toBe(true)
  const [first] = frames
  for (const frame of frames) {
    expect(frame.left).toBeCloseTo(first.left, 0)
    expect(frame.top).toBeCloseTo(first.top, 0)
    expect(frame.width).toBeCloseTo(first.width, 0)
  }
  expect(frames.at(-1)!.height).toBeGreaterThan(first.height)
  expect(await page.evaluate(() => [...CSS.highlights.keys()])).toEqual(['review'])
  await page.keyboard.press('Escape')
  await expect.poll(() => page.evaluate(() => CSS.highlights.size)).toBe(0)
})

test('Escape and outside clicks fold the editor up without shifting its top edge or the next note', async ({
  page,
  sample,
}) => {
  sample.cli('annotate', sample.ref, 'review.md', '-m', '已有意见')
  await page.goto(`${sample.url}?file=review.md`)
  await page.locator('.capsule').click()
  const editor = page.locator('.composer')
  for (const inline of [false, true]) {
    if (inline) await page.getByRole('button', { name: /^标注( ·|$)/ }).click()
    await page.locator('.prose h1').click()
    await page.getByLabel('标注意见').fill('取消这条')
    await expect.poll(() => editor.evaluate((node) => node.style.height)).toBe('auto')
    const samples = editor.evaluate(async (node) => {
      const frames = []
      while (node.isConnected) {
        const { top, left, width, height } = node.getBoundingClientRect()
        const next = document.querySelector('.thread button')?.getBoundingClientRect().top
        frames.push({ top, left, width, height, next })
        await new Promise(requestAnimationFrame)
      }
      return frames
    })
    if (inline) {
      // A written opinion survives a stray click. An empty editor does not need to.
      await page.locator('.prose li').first().click()
      await expect(page.getByLabel('标注意见')).toHaveValue('取消这条')
      await page.getByLabel('标注意见').fill('')
      await page.locator('.prose li').first().click()
    } else await page.keyboard.press('Escape')
    await expect(editor).toHaveCount(0)
    const frames = await samples
    const [first] = frames
    expect(frames.some((f) => f.height > 0 && f.height < first.height - 1)).toBe(true)
    for (const frame of frames) {
      expect(frame.top).toBeCloseTo(first.top, 0)
      expect(frame.left).toBeCloseTo(first.left, 0)
      expect(frame.width).toBeCloseTo(first.width, 0)
    }
    if (inline) {
      const next = await page.locator('.thread button').first().boundingBox()
      expect(Math.abs(frames.at(-1)!.next! - next!.y)).toBeLessThan(5)
    }
    await expect(page.locator('.margin-ink, .receipt')).toHaveCount(0)
    await expect(page.locator('.capsule')).toHaveAttribute('aria-pressed', 'true')
  }
})

test('a new selection interrupts cancellation with an empty, focused editor', async ({ page, sample }) => {
  await page.goto(`${sample.url}?file=review.md`)
  await page.locator('.capsule').click()
  await page.locator('.prose h1').click()
  const field = page.getByLabel('标注意见')
  await field.fill('丢弃我')
  await field.press('Escape')
  await page.locator('.prose li').first().click()
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('')
  await expect(page.locator('.composer blockquote')).toContainText('20:15 的二等座')
  await expect.poll(() => page.locator('.composer').evaluate((node) => node.style.height)).toBe('auto')
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await expect(field).toHaveCount(0)
  expect(sample.cli('annotate', sample.ref).annotations).toEqual([])
})

test('holding the pointer at the bottom continues whole-line selection to the last row', async ({
  page,
  sample,
}) => {
  const { url } = plainText(sample)
  await page.goto(`${url}?file=timetable.txt`)
  await page.locator('.capsule').click()
  const area = (await page.locator('.reader').boundingBox())!
  const start = (await page.locator('[data-source="4"]').boundingBox())!
  await page.mouse.move(start.x + 54, start.y + 4)
  await page.mouse.down()
  await page.mouse.move(start.x + 54, area.y + area.height - 1, { steps: 8 })
  await expect
    .poll(() => page.locator('.reader').evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight))
    .toBeLessThan(1)
  await page.mouse.up()
  await expect(page.locator('.composer blockquote')).toContainText('第 4 班')
  await expect(page.locator('.composer blockquote')).toContainText('第 60 班')
  await expect(page.getByLabel('标注意见')).toBeFocused()
})

test('fenced code gets its colors in Markdown, while notes keep their place', async ({ page, sample }) => {
  const colored = (kind: string) =>
    page.evaluate(
      (name) =>
        [...(CSS.highlights.get(name) ?? [])].map(({ startContainer, startOffset, endOffset }) =>
          startContainer.textContent!.slice(startOffset, endOffset).trim(),
        ),
      `code-${kind}`,
    )
  writeFileSync(
    join(sample.dir, 'fare.md'),
    "# 票价\n\n```ts\nconst fare = 28\nconst kind = '夜班'\n```\n\n```nonsense\nconst plain = 1\n```\n",
  )
  const { ref, url } = sample.cli('deliver', sample.dir)
  await page.goto(`${url}?file=fare.md`)
  await expect.poll(() => colored('keyword')).toEqual(['const', 'const'])
  expect(await colored('number')).toEqual(['28'])
  expect((await colored('string')).join('')).toBe("'夜班'")
  await page.locator('.capsule').click()
  const code = (await page.locator('pre code').first().boundingBox())!
  const letter = await page
    .locator('pre code')
    .first()
    .evaluate((el) => {
      const range = document.createRange()
      range.setStart(el.firstChild!, 6)
      range.setEnd(el.firstChild!, 10)
      return range.getBoundingClientRect().toJSON() as DOMRect
    })
  await page.mouse.move(letter.x + 1, code.y + 10)
  await page.mouse.down()
  await page.mouse.move(letter.x + letter.width - 1, code.y + 10, { steps: 5 })
  await page.mouse.up()
  await expect(page.locator('.composer blockquote')).toHaveText('fare')
  await page.getByLabel('标注意见').fill('核对票价')
  await submitNote(page)
  await expect(page.getByLabel('标注意见')).toHaveCount(0)
  expect(await colored('keyword')).toEqual(['const', 'const'])
  const [note] = sample.cli('annotate', ref).annotations
  expect(note.positions).toMatchObject([{ type: 'markdown', line: 4, end_line: 4, quote: 'fare' }])
})

test('a page cannot break the review window with forged selections', async ({ page, sample }) => {
  await page.goto(`${sample.url}?view=index.html`)
  await page.locator('.capsule').click()
  const frame = page.frames().find((f) => f.parentFrame())!
  await frame.waitForLoadState()
  await frame.evaluate(async () => {
    const box = { x: 0, y: 0, width: 9, height: 9 }
    const pick = { type: 'artiflux:pick', x: 1, y: 1, box, selector: 'h1', quote: '伪造' }
    for (const forged of [{ context: { n: 1n } }, { rect: { x: 1n } }, { rect: {} }, { box: 'x' }]) {
      parent.postMessage({ ...pick, ...forged }, '*')
      // Each one has its own chance to be shown.
      await new Promise((resolve) => setTimeout(resolve, 60))
    }
    parent.postMessage({ ...pick, quote: '有效' }, '*')
  })
  await expect(page.locator('.composer blockquote')).toHaveText('有效')
})
