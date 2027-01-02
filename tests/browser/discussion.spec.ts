import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { annotate, complete } from '../../src/app/annotations.ts'
import { uid } from '../../src/storage/catalog.ts'
import { expect, test } from './fixtures.ts'

const toolPositions = (page: Page) =>
  page.locator('.toolbar .tools button').evaluateAll((buttons) =>
    buttons.map((button) => {
      const { x, y, width, height } = button.getBoundingClientRect()
      return [x, y, width, height]
    }),
  )

test('a long discussion keeps the question and recent replies together in a narrow sidebar', async ({
  page,
  sample,
}) => {
  const { lib, ref } = sample
  const note = annotate(lib, { ref, target: 'review.md:5-7', message: '核对余票' }, 'web')
  for (let i = 1; i <= 6; i++) annotate(lib, { ref: note.note_ref, message: `回复 ${i}` }, i % 2 ? 'codex' : 'web')
  await page.addInitScript(() => localStorage.setItem('--notes-width', '280'))
  await page.goto(note.url)
  const thread = page.locator('.thread')
  const source = thread.locator('.location')
  await expect(source).toHaveAccessibleName(/review\.md L5–L7$/)
  await expect(source).toHaveAccessibleDescription(/把人数加到 4 人/)
  const quote = source.locator('.quote')
  expect(await quote.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
  await expect(thread.locator('.original .opinion')).toHaveText('核对余票')
  const visible = thread.locator('.reply:visible p')
  await expect(visible).toHaveText(['回复 4', '回复 5', '回复 6'])
  const avatars = await thread
    .locator('.avatar:visible')
    .evaluateAll((icons) => icons.map((icon) => icon.innerHTML))
  expect(avatars[1]).toBe(avatars[0])
  expect(avatars[2]).not.toBe(avatars[0])
  const earlier = thread.getByText('3 条较早回复')
  await earlier.press('Enter')
  await expect(visible).toHaveCount(6)
  annotate(lib, { ref: note.note_ref, message: '新的答复' }, 'a-long-team-member-name/codex')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(visible.last()).toHaveText('新的答复')
  await expect(visible.first()).toHaveText('回复 1')
  await earlier.click()
  await expect(visible).toHaveText(['回复 4', '回复 5', '回复 6', '新的答复'])
  expect(await page.locator('.discussion').evaluate((el) => el.scrollWidth === el.clientWidth)).toBe(true)
})

test('the quote stays concentric with its card as spacing changes', async ({ page, sample }) => {
  const note = annotate(sample.lib, { ref: sample.ref, target: 'review.md:5', message: '核对余票' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(note.url)
  for (const density of [1, 0.9]) {
    const { gaps, difference } = await page.locator('.card .reference').evaluate((quote, density) => {
      document.documentElement.style.setProperty('--density', String(density))
      const card = quote.closest('.card')!
      const outer = card.getBoundingClientRect()
      const inner = quote.getBoundingClientRect()
      const radius = (el: Element) => Number.parseFloat(getComputedStyle(el).borderTopLeftRadius)
      return {
        gaps: [inner.top - outer.top, inner.left - outer.left, outer.right - inner.right],
        difference: radius(card) - radius(quote),
      }
    }, density)
    for (const gap of gaps) expect(gap).toBeCloseTo(difference, 1)
  }
})

test('the compact multi-selection still lets the reviewer jump to every excerpt', async ({ page, sample }) => {
  const { lib, ref, url } = sample
  const positions = [5, 7, 13, 15].map((line) => ({ type: 'source' as const, line, end_line: line, quote: '' }))
  complete(lib, { ref, request_id: uid(), notes: [{ target: 'review.md', positions, message: '核对车次' }] })
  await page.goto(`${url}?file=review.md`)
  await page.locator('.toolbar .talk').click()
  const excerpts = page.locator('.thread .excerpt:visible')
  await expect(excerpts).toHaveCount(2)
  await page.getByText('其余 2 处').click()
  await expect(excerpts).toHaveCount(4)
  await excerpts.last().click()
  await expect(page.locator('.line-ink')).toBeVisible()
  const offset = await page.locator('.line-ink').evaluate((ink) => {
    const row = document.querySelector('[data-block="15"]')!
    return ink.getBoundingClientRect().top - row.getBoundingClientRect().top
  })
  expect(offset).toBeCloseTo(0, 0)
})

test('one continuous resolved list keeps pending in view and filters by file and version', async ({
  page,
  sample,
}) => {
  const { lib, ref, dir } = sample
  const old = annotate(lib, { ref, target: 'review.md:5', message: '余票数字？' })
  const hidden = annotate(lib, { ref, target: 'index.html', message: '只有状态' })
  annotate(lib, { ref: hidden.note_ref, action: 'resolve' })
  annotate(lib, { ref, target: 'review.md', message: '仍需核对' })
  writeFileSync(join(dir, 'extra.md'), '更多说明')
  const next = lib.deliver(dir)
  for (let i = 0; i < 6; i++) {
    const n = annotate(lib, { ref: next.ref, target: i < 3 ? 'index.html' : 'review.md', message: `问题${i}` })
    annotate(lib, { ref: n.note_ref, action: 'resolve', message: `回复${i}` }, 'codex')
  }
  annotate(lib, { ref: old.note_ref, message: '过程记录' }, 'codex')
  annotate(lib, { ref: old.note_ref, action: 'resolve', message: '旧问题刚得到回答' }, 'codex')
  annotate(lib, { ref: next.ref, target: 'index.html', message: '新版待办' })
  const reads: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/api/feedback?')) reads.push(req.url())
  })
  await page.goto(next.url)
  await page.locator('.toolbar .talk').click()
  const previews = page.locator('.note-preview')
  const title = page.locator('.resolved > summary span')
  await page.getByRole('tab', { name: '只看本页 0' }).click()
  await expect(title).toHaveText('已解决 · 3')
  await title.click()
  await expect(previews).toHaveCount(3)
  await expect(previews.last().locator('time')).toBeVisible()
  await page.getByRole('tab', { name: '未解决 2' }).click()
  await title.click()
  await expect(title).toHaveText('已解决 · 8')
  await expect(previews).toHaveCount(8)
  await expect(previews.first()).toContainText('旧问题刚得到回答')
  await expect(previews.first()).not.toContainText('过程记录')
  expect(reads).toHaveLength(0)
  const panel = page.locator('.discussion')
  await panel.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  await title.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  expect(await panel.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  const titleY = () => title.evaluate((el) => el.getBoundingClientRect().y)
  const expandedY = await titleY()
  await title.click()
  await expect(previews.first()).toBeHidden()
  expect(await titleY()).toBe(expandedY)
  await title.click()
  await expect(previews.first()).toBeVisible()
  expect(await titleY()).toBe(expandedY)
  await previews.last().scrollIntoViewIfNeeded()
  await expect(previews.last()).toBeInViewport()
  await expect(previews.last()).toContainText('只有状态')
  await expect(page.getByText('新版待办')).toBeVisible()
  await page.getByRole('button', { name: '筛选标注版本' }).click()
  await page.locator('.options .option').filter({ hasText: 'v1' }).click()
  await expect(previews).toHaveCount(2)
  await expect(page.getByText('新版待办')).toBeVisible()
  await expect(title).toHaveText('已解决 · 2')
  await previews.first().getByRole('button').click()
  await expect(previews.first()).toContainText('过程记录')
  await previews.first().getByRole('button', { name: '定位原文 review.md L5', exact: true }).press('Enter')
  await expect(page).toHaveURL(/note@1$/)
  await expect(page.locator('.resolved .thread[data-active]')).toContainText('旧问题刚得到回答')
  await expect(page.getByRole('tab', { name: '未解决 1' })).toBeVisible()
  await expect(page.locator('.notes')).not.toContainText('新版待办')
  await page.getByRole('button', { name: '返回 v2' }).click()
  await expect(page).toHaveURL(next.url)
  await page.goto(hidden.url)
  await expect(page.locator('.resolved .thread[data-active]')).toContainText('只有状态')
})

test('locating a resolved comment keeps its position, neighbours and unfinished follow-up', async ({
  page,
  sample,
}) => {
  const { lib, ref, url } = sample
  const note = annotate(lib, { ref, target: 'review.md:5', message: '检查车票' })
  annotate(lib, { ref: note.note_ref, action: 'resolve', message: '已核对' }, 'codex')
  annotate(lib, { ref, target: 'review.md:1', message: '还需确认' })
  for (let i = 0; i < 6; i++) {
    const next = annotate(lib, { ref, target: 'review.md', message: `其他问题 ${i}` })
    annotate(lib, { ref: next.note_ref, action: 'resolve' })
  }
  await page.goto(url)
  await page.locator('.toolbar .talk').click()
  await page.getByRole('tab', { name: '未解决 1' }).click()
  const previews = page.locator('.note-preview')
  await page.locator('.resolved > summary').click()
  const last = previews.last()
  await last.getByRole('button').click()
  await last.getByRole('button', { name: '回复', exact: true }).click()
  await last.getByRole('textbox').fill('我再确认一下')
  const panel = page.locator('.discussion')
  const scroll = () => panel.evaluate((el) => el.scrollTop)
  const before = await scroll()
  expect(before).toBeGreaterThan(0)
  await last.locator('.location').click()
  await expect(page).toHaveURL(/note@1/)
  await expect(page.locator('.line-ink')).toBeVisible()
  await expect(last.locator('.thread[data-active]')).toContainText('检查车票')
  await expect(last.getByRole('textbox')).toHaveValue('我再确认一下')
  await expect(page.locator('.resolved > summary')).toContainText('已解决 · 7')
  await expect(panel.locator('.note-group .thread')).toHaveText([/还需确认/])
  expect(await scroll()).toBe(before)
  await last.getByRole('button', { name: '追问', exact: true }).click()
  await expect(panel.locator('.note-group .thread')).toHaveCount(2)
  await expect(previews).toHaveCount(6)
})

test('resolved notes fill a tall panel and keep the last follow-up in view', async ({ page, sample }) => {
  const { lib, ref } = sample
  for (let i = 1; i <= 45; i++) {
    const n = annotate(lib, { ref, target: 'review.md', message: `问题 ${i}` })
    annotate(lib, { ref: n.note_ref, action: 'resolve', message: `回答 ${i}` }, 'codex')
  }
  await page.setViewportSize({ width: 1280, height: 2350 })
  await page.goto(`${sample.url}?file=review.md`)
  await page.locator('.toolbar .talk').click()
  await expect(page.locator('.resolved > summary')).toContainText('已解决 · 45')
  await page.locator('.resolved > summary').click()
  const panel = page.locator('.discussion')
  await expect.poll(() => panel.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0)
  await page.setViewportSize({ width: 1280, height: 720 })
  const previews = page.locator('.note-preview')
  await panel.evaluate((el) => el.scrollTo(0, el.scrollHeight))
  await expect(previews).toHaveCount(45)
  const last = previews.last()
  await expect(last.locator('.question')).toHaveText('问题 1')
  await last.getByRole('button').click()
  const reply = last.getByRole('button', { name: '回复', exact: true })
  await expect(reply).toBeInViewport({ ratio: 1 })
  await reply.click()
  await expect(last.getByRole('textbox')).toBeFocused()
  await expect(last.getByRole('button', { name: '追问' })).toBeInViewport({ ratio: 1 })
  await last.getByRole('textbox').press('Escape')
  await last.locator('.location').click()
  await expect(page).toHaveURL(/note@1/)
  await page.reload()
  await expect(last.locator('.thread[data-active]')).toContainText('问题 1')
  await expect(last.locator('.reply')).toBeInViewport()
  await expect(previews).toHaveCount(45)
})

test('a merged prompt opens only the latest reply inline among all files', async ({ page, sample }) => {
  const { lib, ref } = sample
  const notes = Array.from(
    { length: 10 },
    (_, i) => annotate(lib, { ref, target: i % 2 ? 'review.md' : 'index.html', message: `核对${i}` }).note_ref,
  )
  const answer = (index: number) =>
    annotate(lib, { ref: notes[index], action: 'resolve', message: `已核对${index}` }, 'codex')
  answer(0)
  await page.goto(sample.url)
  await expect(page.locator('.toolbar .talk')).toHaveAccessibleName('标注 · 9 条未解决')
  const refresh = () => page.evaluate(() => window.dispatchEvent(new Event('focus')))
  const button = page.locator('.toolbar .talk')
  const before = await toolPositions(page)
  await button.hover()
  await expect(page.getByRole('tooltip')).toHaveText('标注')
  annotate(lib, { ref: notes[1], action: 'resolve' }, 'codex')
  await refresh()
  await expect(button).toHaveAccessibleName('codex 解决了 1 条标注')
  await expect(button.getByRole('status')).toContainText('解决了 1 条标注')
  for (let i = 2; i < 6; i++) answer(i)
  await refresh()
  await expect(button).toHaveAccessibleName('codex 回复了 5 条标注')
  await expect(page.getByRole('tooltip')).toHaveCount(0)
  await expect(button.locator('.bubble')).toContainText('4 条未解决')
  await expect(button.getByRole('status')).toBeInViewport({ ratio: 1 })
  await expect(button.getByRole('status')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  expect(await toolPositions(page)).toEqual(before)
  expect(await button.evaluate((b) => getComputedStyle(b, '::after').content)).toBe('"!"')
  annotate(lib, { ref: notes[2], message: '补充说明' }, 'codex')
  for (let i = 6; i < 10; i++) answer(i)
  await refresh()
  await expect(button).toHaveAccessibleName('codex 回复了 9 条标注')
  await expect(button.getByRole('status')).toContainText('回复了 9 条标注')
  expect(await toolPositions(page)).toEqual(before)
  const reads: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/api/feedback?')) reads.push(new URL(req.url()).searchParams.get('ref')!)
  })
  const original = page.url()
  await button.getByRole('status').click()
  await expect(page.getByRole('tab', { name: '未解决 0' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.note-preview')).toHaveCount(10)
  const latest = page.locator('.note-preview').first()
  await expect(latest.locator('.reply')).toContainText('已核对9')
  await expect(latest.locator('.reply')).toBeInViewport()
  await expect(page.locator('.note-preview').last()).toContainText('核对0')
  expect(reads).toEqual([notes[9]])
  await latest.locator(':scope > button').click()
  await expect(latest.locator('button')).toHaveAttribute('aria-expanded', 'false')
  await expect(page).toHaveURL(original)
  await page.reload()
  await expect(page.locator('.toolbar .talk')).toHaveAccessibleName('标注')
  await page.locator('.toolbar .talk').click()
  await page.locator('.resolved > summary').click()
  const first = page.locator('.note-preview').first()
  await first.getByRole('button').click()
  await first.getByRole('button', { name: '回复', exact: true }).click()
  await first.getByRole('textbox').fill('还需核实这一点')
  await first.getByRole('button', { name: '追问', exact: true }).click()
  await expect(page.getByRole('tab', { name: '只看本页 1' })).toBeVisible()
  await expect(page.locator('.thread')).toContainText('还需核实这一点')
  await expect(page.locator('.note-preview')).toHaveCount(9)
  await expect(page.locator('.resolved')).not.toContainText('还需核实这一点')
})

test('a late reply jumps deep into the current file without changing its version or resolution order', async ({
  page,
  sample,
}) => {
  const { lib, ref, dir } = sample
  const old = annotate(lib, { ref, target: 'review.md', message: '第一处' })
  annotate(lib, { ref: old.note_ref, action: 'resolve', message: '早先的回答' }, 'codex')
  writeFileSync(join(dir, 'extra.md'), '新版本')
  const next = lib.deliver(dir)
  for (let i = 0; i < 30; i++) {
    const n = annotate(lib, { ref: next.ref, target: 'review.md', message: `问题 ${i}` })
    annotate(lib, { ref: n.note_ref, action: 'resolve', message: `回答 ${i}` }, 'codex')
  }
  await page.goto(`${next.url}?file=review.md`)
  const button = page.locator('.toolbar .talk')
  await expect(button).toHaveAccessibleName('标注')
  const previews = page.locator('.note-preview')
  await button.click()
  await page.locator('.resolved > summary').click()
  await previews.first().getByRole('button').click()
  await previews.first().locator('.location').click()
  await expect(previews.first().locator('.thread[data-active]')).toBeVisible()
  const original = page.url()
  await button.click()
  await expect(page.locator('.notes')).toHaveCount(0)
  const last = previews.last()
  async function receive(message: string) {
    annotate(lib, { ref: old.note_ref, message }, 'codex')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await button.getByRole('status').click()
    await expect(previews).toHaveCount(31)
    await expect(previews.first().locator('.question')).toHaveText('问题 29')
    await expect(last.locator('.reply.arrived')).toContainText(message)
    await expect(last.locator('.reply').last()).toBeInViewport({ ratio: 1 })
  }
  await receive('补充第一处的说明')
  await button.click()
  await expect(page.locator('.notes')).toHaveCount(0)
  await receive('再补充一条')
  await expect(page.getByRole('tab', { name: '未解决 0' })).toHaveAttribute('aria-selected', 'true')
  await expect(page).toHaveURL(original)
  await last.getByRole('button', { name: '回复', exact: true }).click()
  await last.getByRole('textbox').fill('第一处仍需调整')
  await last.getByRole('textbox').press('Enter')
  await expect(page.getByRole('tab', { name: '未解决 1' })).toBeVisible()
  await expect(previews).toHaveCount(30)
  await expect(page.locator('.thread')).toContainText('第一处仍需调整')
})

test('a prompt for an open discussion scrolls to its latest answer in the existing group', async ({
  page,
  sample,
}) => {
  const { lib, ref } = sample
  for (let i = 0; i < 6; i++) annotate(lib, { ref, target: 'index.html', message: `待办 ${i}` })
  const n = annotate(lib, { ref, target: 'review.md', message: '还没确定' })
  await page.goto(`${sample.url}?view=index.html`)
  const button = page.locator('.toolbar .talk')
  await expect(button).toHaveAccessibleName('标注 · 7 条未解决')
  annotate(lib, { ref: n.note_ref, message: '需要确认规则' }, 'codex')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(button).toHaveAccessibleName('codex 回复了 1 条标注')
  await button.click()
  await expect(page.locator('.note-group .thread')).toHaveCount(7)
  const reply = page.locator('.thread .reply')
  await expect(reply).toContainText('需要确认规则')
  await expect(reply).toBeInViewport({ ratio: 1 })
  await page.getByRole('tab', { name: '只看本页 6' }).click()
  await expect(page.locator('.thread')).toHaveCount(6)
})

test('a new delivery and replies keep the current editor and expanded discussion in place', async ({
  page,
  sample,
}) => {
  const { lib, ref, dir } = sample
  const old = annotate(lib, { ref, target: 'review.md', message: '旧版的疑问' })
  writeFileSync(join(dir, 'extra.md'), '新版本')
  const next = lib.deliver(dir)
  const closed = annotate(lib, { ref: next.ref, target: 'review.md', message: '需要追问' })
  annotate(lib, { ref: closed.note_ref, action: 'resolve', message: '此前的答复' }, 'codex')
  await page.goto(`${next.url}?file=review.md`)
  await page.locator('.toolbar .talk').click()
  const card = page.locator(`[data-note="${old.id}"]`)
  await card.getByRole('button', { name: '回复', exact: true }).click()
  const editor = card.getByRole('textbox')
  await editor.fill('正在写的反馈')
  writeFileSync(join(dir, 'extra.md'), '再交付一次')
  lib.deliver(dir)
  annotate(lib, { ref: old.note_ref, action: 'resolve', message: '刚回答了旧版的问题' }, 'codex')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(card.locator('.reply')).toContainText('刚回答了旧版的问题')
  await expect(editor).toBeFocused()
  await expect(editor).toHaveValue('正在写的反馈')
  await editor.press('Enter')
  await expect(card).toContainText('正在写的反馈')
  await expect(card).not.toHaveAttribute('data-resolved', 'true')
  await expect(card.locator('.reply .done')).toHaveText('已解决')
  await expect(card.locator('.reply .reopening')).toHaveText('重新打开')
  await page.locator('.resolved > summary').click()
  const preview = page.locator('.note-preview').filter({ hasText: '需要追问' })
  await preview.getByRole('button').click()
  await preview.getByRole('button', { name: '回复', exact: true }).click()
  const followUp = preview.getByRole('textbox')
  await followUp.fill('追问内容')
  for (let i = 0; i < 5; i++) {
    const n = annotate(lib, { ref: next.ref, target: 'review.md', message: `问题 ${i}` })
    annotate(lib, { ref: n.note_ref, action: 'resolve', message: '新回答' }, 'alex')
  }
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText('已解决 · 6')).toBeVisible()
  await expect(page.locator('.note-preview')).toHaveCount(6)
  await expect(followUp).toBeFocused()
  await expect(followUp).toBeInViewport()
  await expect(followUp).toHaveValue('追问内容')
  await followUp.press('Escape')
  await preview.locator(':scope > button').click()
  await expect(page.locator('.note-preview').last()).toContainText('此前的答复')
})

test('a temporary reply prompt leaves the mobile tools available, then clears itself', async ({
  page,
  sample,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const { lib, ref } = sample
  const note = annotate(lib, { ref, target: 'review.md', message: '手机验收' })
  await page.goto(`${sample.url}?file=review.md`)
  const button = page.locator('.toolbar .talk')
  await expect(button).toHaveAccessibleName('标注 · 1 条未解决')
  const before = await toolPositions(page)
  annotate(lib, { ref: note.note_ref, action: 'resolve', message: '已验证' }, 'codex')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(button).toHaveAccessibleName('codex 回复了 1 条标注')
  await expect(button.getByRole('status')).toBeInViewport({ ratio: 1 })
  expect(await toolPositions(page)).toEqual(before)
  await expect(page.getByRole('button', { name: '作品操作', exact: true })).toBeVisible()
  await expect(button).toHaveAccessibleName('标注', { timeout: 9000 })
  await expect(button.getByRole('status')).toHaveCount(0)
  await expect.poll(() => button.evaluate((b) => getComputedStyle(b, '::after').visibility)).toBe('hidden')
  expect(await toolPositions(page)).toEqual(before)
  await button.click()
  await expect(page.locator('.note-preview')).toContainText('已验证')
})
