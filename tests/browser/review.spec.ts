import { appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, submitNote, test } from './fixtures.ts'

test('a selection opens one focused editor, dismisses without clicking through and saves to the CLI', async ({
  page,
  sample,
}) => {
  await page.goto(sample.url)
  const guest = page.frameLocator('iframe[title=Artifact]')
  const seat = guest.locator('#night-seat')
  const radio = guest.locator('[value=revise]')
  await radio.check()
  const mark = page.getByRole('button', { name: '点选页面元素' })
  const editor = page.getByRole('textbox', { name: '标注意见' })
  await mark.click()
  await seat.click()
  await expect(editor).toBeFocused()
  const context = page.locator('.composer details > code')
  await expect(context).toBeHidden()
  await page.locator('.composer summary').click()
  await expect(context).toBeVisible()
  await expect(context).toContainText('LH 028')
  await editor.fill('取消这条')
  await page.keyboard.press('Escape')
  await expect(editor).toHaveCount(0)
  await expect(mark).toHaveAttribute('aria-pressed', 'true')
  await seat.click()
  await expect(editor).toHaveValue('')
  await page.mouse.click(180, 180)
  await expect(editor).toHaveCount(0)
  await expect(mark).toHaveAttribute('aria-pressed', 'true')
  expect(sample.cli('annotate', sample.ref).annotations).toHaveLength(0)

  await seat.click()
  await editor.fill('余票太暗')
  await submitNote(page)
  await expect(editor).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: '已提交' })).toBeVisible()
  await expect(radio).toBeChecked()
  const notes = sample.cli('annotate', sample.ref).annotations
  expect(notes).toHaveLength(1)
  expect(notes[0]).toMatchObject({
    target: 'index.html',
    positions: [
      {
        type: 'element',
        quote: '余 8 张',
        selector: '#night-seat',
        context: { train: 'LH 028', departure: '20:15', passengers: 2, remaining: 8 },
      },
    ],
    text: '余票太暗',
  })

  await expect(mark).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('button', { name: /^标注( ·|$)/ }).click()
  await page.getByRole('button', { name: '回复', exact: true }).click()
  await page.getByPlaceholder('写下回复…').fill('已提亮')
  await page.getByRole('button', { name: '回复并标为已解决' }).click()
  await expect(page.getByRole('tab', { name: '当前文件 0' })).toBeVisible()
  await expect(page.locator('.thread .done')).toBeVisible()
  await page.getByRole('button', { name: '重新打开' }).click()
  await expect(page.getByRole('tab', { name: '当前文件 1' })).toBeVisible()
  expect(sample.cli('annotate', notes[0].note_ref).annotations[0].replies).toMatchObject([
    { action: 'resolve', text: '已提亮', author: 'web' },
    { action: 'reopen', author: 'web' },
  ])
  await expect(radio).toBeChecked()
})

test('a sold-out train keeps the selected trip with the note and checks the next train for the whole party', async ({
  page,
  sample,
}) => {
  await page.goto(sample.url)
  const guest = page.frameLocator('iframe[title=Artifact]')
  await guest.getByRole('button', { name: /21:05/ }).click()
  const later = guest.getByRole('button', { name: /改乘 22:10/ })
  await page.locator('.capsule').click()
  await later.click()
  await page.getByLabel('标注意见').fill('改乘要多花多少钱？')
  await submitNote(page)
  await expect(page.getByLabel('标注意见')).toHaveCount(0)
  const [note] = sample.cli('annotate', sample.ref).annotations
  expect(note.positions).toMatchObject([
    {
      selector: '#later',
      context: { train: 'LH 030', departure: '21:05', passengers: 2, remaining: 0 },
    },
  ])
  await later.click()
  await expect(guest.getByText('¥84')).toBeVisible()
  const plus = guest.getByRole('button', { name: '增加人数' })
  await plus.click()
  await expect(guest.getByText('¥126')).toBeVisible()
  await plus.click()
  await expect(guest.getByText('还差 1 张票')).toBeVisible()
  await guest.getByRole('button', { name: /21:05/ }).click()
  await expect(later).toBeHidden()
  await guest.getByRole('button', { name: '减少人数' }).click()
  await expect(later).toBeVisible()
})

test('reduced motion shows the confirmation in place and a new pick interrupts it', async ({ page, sample }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`${sample.url}?file=review.md`)
  await page.locator('.capsule').click()
  await page.locator('.prose h1').click()
  const field = page.getByLabel('标注意见')
  await field.fill('核对标题')
  const from = (await page.locator('.floating-editor').boundingBox())!
  await submitNote(page)
  const receipt = page.getByRole('status').filter({ hasText: '已提交' })
  await expect(receipt).toBeVisible()
  const pill = (await receipt.boundingBox())!
  expect(pill.y).toBeCloseTo(from.y, 0)
  expect(pill.x + pill.width / 2).toBeCloseTo(from.x + from.width / 2, 0)
  expect(pill.height).toBeLessThan(from.height)
  await expect(receipt).toHaveCSS('pointer-events', 'none')
  await page.locator('.capsule').click()
  await page.locator('.prose li').first().click()
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('')
  await expect(receipt).toHaveCount(0)
  await field.press('Escape')
  expect(sample.cli('annotate', sample.ref).annotations).toHaveLength(1)
})

test('the host confirms a proposed result and a failed write stays available for manual retry', async ({
  page,
  sample,
}) => {
  await page.goto(sample.url)
  const guest = page.frameLocator('iframe[title=Artifact]')
  await guest.locator('[value=accept]').check()
  const send = guest.getByRole('button', { name: '提交选择' })
  await send.click()
  const dialog = page.getByRole('dialog', { name: '确认提交页面结果' })
  await expect(dialog.getByRole('button', { name: '取消' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(guest.locator('output')).toHaveText('已取消，可以重新选择')
  expect(sample.cli('annotate', sample.ref).results).toEqual([])

  const ids: string[] = []
  await page.route('**/api/results', async (route) => {
    ids.push(route.request().postDataJSON().request_id)
    if (ids.length > 1) return route.continue()
    await route.fulfill({ status: 503, json: { error: { code: 'FAILED', message: '请重试' } } })
  })
  await send.click()
  const confirm = dialog.getByRole('button', { name: '确认提交' })
  await confirm.click()
  await expect(dialog.getByRole('alert')).toHaveText('请重试')
  await expect(dialog).toContainText('accept')
  expect(sample.cli('annotate', sample.ref).results).toEqual([])
  await dialog.getByRole('button', { name: '重试提交' }).click()
  await expect(guest.locator('output')).toHaveText('选择已提交')
  expect(ids[0]).toMatch(/^[a-f0-9]{24}$/)
  expect(ids).toEqual([ids[0], ids[0]])
  expect(sample.cli('annotate', sample.ref).results).toMatchObject([
    {
      id: ids[0],
      key: 'visual_review',
      target: 'index.html',
      payload: { decision: 'accept', train: 'LH 028', departure: '20:15', passengers: 2, remaining: 8 },
    },
  ])
})

test('the version picker and the file drawer preserve a fixed comparison on small screens', async ({
  page,
  sample,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  appendFileSync(join(sample.dir, 'style.css'), '\n/* new edition */')
  const two = sample.cli('deliver', sample.dir, '-m', '调整夜间样式')
  await page.goto(new URL('/', two.url).href)
  await page.getByRole('link', { name: /night-review/ }).click()
  const picker = page.getByRole('button', { name: '切换版本' })
  await picker.click()
  const dialog = page.getByRole('dialog', { name: '切换版本' })
  await expect(dialog).toContainText('核对票价')
  await expect(dialog).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  await expect(picker).toBeFocused()
  await picker.click()
  await dialog.getByRole('link', { name: '与当前版本对比', exact: true }).click()
  await expect(page.locator('iframe')).toHaveCount(2)
  const original = page.frameLocator('iframe[title=对比原版]')
  await expect(original.locator('#night-seat')).toHaveText('余 8 张')
  expect(await original.locator('body').evaluate(() => 'artiflux' in window)).toBe(false)
  const files = page.getByRole('complementary', { name: '文件' })
  await page.getByRole('button', { name: '展开文件栏' }).click()
  await page.getByRole('button', { name: '打开 style.css' }).click()
  await expect(files).toBeHidden()
  await expect(page.getByRole('button', { name: '展开文件栏' })).toBeFocused()
  await expect(page.locator('.diff-captions')).toContainText('#1')
  await expect(page.locator('.diff-captions')).toContainText('#2')
  await expect(page.locator('.diff [data-line]').filter({ hasText: 'new edition' })).toBeVisible()
  await expect(page).toHaveURL(/base=1/)
  await page.getByRole('link', { name: '退出对比', exact: true }).click()
  await expect(page.locator('.source-lines')).toContainText('new edition')
})

test('a draft refreshes on file changes with no feedback UI or new delivery', async ({ page, sample }) => {
  const draft = sample.cli('preview', sample.dir)
  await page.goto(draft.url)
  const guest = page.frameLocator('iframe[title=Artifact]')
  await expect(guest.locator('#night-seat')).toHaveText('余 8 张')
  expect(await guest.locator('body').evaluate(() => 'artiflux' in window)).toBe(false)
  await expect(page.getByRole('button', { name: /^标注( ·|$)/ })).toHaveCount(0)
  writeFileSync(join(sample.dir, 'index.html'), '<h1>工作稿已更新</h1>')
  await expect(guest.locator('h1')).toHaveText('工作稿已更新')
  const [id] = sample.ref.split('/v')
  expect(sample.cli('show', id).ref).toBe(sample.ref)
  await page.goto(sample.url)
  await expect(guest.locator('#night-seat')).toHaveText('余 8 张')
})
test('CLI notes appear on focus and switching files releases the original deep link', async ({ page, sample }) => {
  await page.goto(sample.url)
  const panel = page.getByRole('button', { name: /^标注( ·|$)/ })
  await panel.click()
  await expect(page.getByText('这个文件还没有标注')).toBeVisible()
  const note = sample.cli('annotate', sample.ref, 'review.md:5-7', '-m', '请核对候补规则')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.getByRole('tab', { name: '全部文件 1' }).click()
  await page.getByRole('button', { name: /review\.md L5–L7$/ }).click()
  const highlight = page.locator('.line-ink')
  await expect(highlight).toBeVisible()
  await expect(page.locator('[data-source="5"]')).toContainText('二等座')
  const row = await page.locator('[data-source="5"]').boundingBox()
  const band = await highlight.boundingBox()
  expect(band!.y).toBeCloseTo(row!.y, 0)
  expect(band!.height).toBeCloseTo(row!.height * 3, 0)
  await expect(page).toHaveURL(new RegExp(`note@${note.id}`))
  await page.reload()
  await expect(highlight).toBeVisible()
  await page.getByRole('button', { name: '打开 index.html' }).click()
  await expect(page.locator('iframe[title=Artifact]')).toHaveAttribute(
    'src',
    /^\/content\/\w+@\w{40}\.\w+\/index.html$/,
  )
  sample.cli('annotate', note.note_ref, '--resolve')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.getByRole('tab', { name: '全部文件 0' }).click()
  await expect(page.getByText('已解决 · 1')).toBeVisible()
  await expect(page.locator('iframe[title=Artifact]')).toHaveAttribute(
    'src',
    /^\/content\/\w+@\w{40}\.\w+\/index.html$/,
  )
  await expect(page).not.toHaveURL(/note@/)
})
test('Escape closes the active picker first and transient notices do not block cancelling selection', async ({
  page,
  sample,
}) => {
  await page.goto(sample.url)
  const mark = page.getByRole('button', { name: '点选页面元素' })
  await mark.click()
  await page.getByRole('button', { name: '切换版本' }).click()
  const picker = page.getByRole('dialog', { name: '切换版本' })
  await expect(picker).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(picker).toHaveCount(0)
  await expect(mark).toHaveAttribute('aria-pressed', 'true', { timeout: 1000 })
  await page.getByRole('button', { name: '切换版本' }).click()
  await picker.getByRole('button', { name: `复制引用 ${sample.ref}` }).click()
  await expect(page.locator('[aria-live=polite]')).toContainText(sample.ref)
  await page.keyboard.press('Escape')
  await expect(mark).toHaveAttribute('aria-pressed', 'false', { timeout: 1000 })
})
test('the light workspace keeps the guest theme and the capsule collapses under a stationary pointer', async ({
  page,
  sample,
}) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto(sample.url)
  const guest = page.frameLocator('iframe[title=Artifact]')
  const mark = page.getByRole('button', { name: '点选页面元素' })
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light')
  await expect(guest.locator('html')).toHaveCSS('color-scheme', 'dark')
  await expect(mark).toHaveCSS('transition-duration', '0s')
  const fonts = await page.evaluate(async () => {
    await document.fonts.ready
    return Array.from(document.fonts)
      .filter((f) => f.status === 'loaded')
      .map((f) => f.family)
  })
  expect(fonts).toEqual(expect.arrayContaining(['Geist', 'Geist Mono']))

  const width = () => mark.evaluate((el) => el.clientWidth)
  const size = await mark.evaluate((el) => el.clientHeight)
  expect(await width()).toBe(size)
  await mark.hover()
  await expect.poll(width).toBeGreaterThan(size)
  await page.keyboard.press('a')
  await expect(mark).toHaveAttribute('aria-pressed', 'true')
  await expect(mark).toHaveCSS('background-color', 'rgb(144, 57, 45)')
  await guest.locator('#night-seat').hover()
  await expect(guest.locator('html > [aria-hidden="true"]')).toHaveCSS('outline-color', 'rgb(184, 83, 61)')
  await mark.hover()
  await page.keyboard.press('Escape')
  await expect(mark).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(width).toBe(size)
})

test('folding the file rail preserves the live page', async ({ page, sample }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  sample.cli('annotate', sample.ref, 'review.md:5-7', '-m', '请核对范围')
  await page.goto(sample.url)
  const radio = page.frameLocator('iframe[title=Artifact]').locator('[value=revise]')
  await radio.check()
  const file = page.getByRole('button', { name: '打开 review.md' })
  await expect(page.getByRole('button', { name: '查看 review.md 的 1 条未解决标注' })).toBeVisible()
  await page.getByRole('button', { name: '收起文件栏' }).click()
  await expect(file).toBeHidden()
  await page.getByRole('button', { name: '展开文件栏' }).click()
  await expect(radio).toBeChecked()
  await file.click()
  await expect(file).toHaveAttribute('aria-current', 'true')
  await expect(page.getByRole('heading', { name: '湖畔快线 · 周五晚班评审' })).toBeVisible()
})

test('a busy or hidden HTML preview declines a proposal and can still submit later', async ({ page, sample }) => {
  await page.goto(sample.url)
  const seat = page.frameLocator('iframe[title=Artifact]').locator('#night-seat')
  const mark = page.locator('.capsule')
  await mark.click()
  await seat.click()
  const editor = page.getByLabel('标注意见')
  await expect(editor).toBeFocused()
  const propose = () => seat.evaluate(() => Reflect.get(window, 'artiflux').submit('choice', { seats: 8 }))
  expect(await propose()).toBe(false)
  await expect(editor).toBeFocused()
  await editor.press('Escape')
  await mark.click()
  await page.getByRole('button', { name: '源码', exact: true }).click()
  await expect(page.locator('.source-lines')).toBeVisible()
  expect(await propose()).toBe(false)
  await page.getByRole('button', { name: '预览', exact: true }).click()
  expect(await seat.evaluate(() => Reflect.get(window, 'artiflux').submit('invalid', undefined))).toBe(false)
  // Without a click inside the page, nobody asked for this.
  expect(await propose()).toBe(false)
  await seat.click()
  const accepted = propose()
  await page.getByRole('button', { name: '确认提交', exact: true }).click()
  expect(await accepted).toBe(true)
  expect(sample.cli('annotate', sample.ref).results).toMatchObject([{ key: 'choice', payload: { seats: 8 } }])
})

test('a pending save keeps the selection, input and retry through Escape and outside clicks', async ({
  page,
  sample,
}) => {
  await page.goto(`${sample.url}?file=style.css`)
  await page.locator('.capsule').click()
  const editor = page.getByLabel('标注意见')
  await page.locator('[data-source="2"]').click()
  await editor.fill('调整背景')
  await editor.press('Enter')
  await page.locator('[data-source="3"]').click()
  await editor.fill('点击后按 Esc')
  await page.route(
    '**/api/complete',
    async (route) => {
      await page.keyboard.press('Escape')
      await page.mouse.click(120, 140)
      await route.fulfill({ status: 503, json: { error: { code: 'FAILED', message: '未收到回执' } } })
    },
    { times: 1 },
  )
  await expect(page.getByRole('button', { name: '提交 2' })).toBeEnabled()
  await editor.press('Control+Enter')
  await expect(page.getByRole('alert')).toHaveText('未收到回执')
  await expect(editor).not.toBeEditable()
  await page.locator('[data-source="1"]').click({ modifiers: ['Shift'] })
  await expect(editor).toHaveValue('点击后按 Esc')
  await expect(page.locator('.line-ink')).toBeVisible()
  await page.getByRole('button', { name: /^标注( ·|$)/ }).press('Enter')
  await expect(editor).toHaveValue('点击后按 Esc')
  await page.getByRole('button', { name: '重试 2' }).click()
  await expect(editor).toHaveCount(0)
  await expect(page.locator('.capsule')).toHaveAttribute('aria-pressed', 'false')
  expect(sample.cli('annotate', sample.ref).annotations).toMatchObject([
    { text: '调整背景', positions: [{ type: 'source', line: 2, end_line: 2 }] },
    { text: '点击后按 Esc', positions: [{ type: 'source', line: 3, end_line: 3 }] },
  ])
})

test('a lost reply receipt keeps its editor through a refresh and retries only the original request', async ({
  page,
  sample,
}) => {
  const note = sample.cli('annotate', sample.ref, 'index.html', '-m', '余票不够清楚')
  await page.goto(note.url)
  const thread = page.locator('.thread')
  const reply = thread.getByRole('button', { name: '回复', exact: true })
  const input = thread.getByRole('textbox')
  await reply.click()
  await input.fill('已调整')
  const ids: string[] = []
  await page.route('**/api/annotations', async (route) => {
    ids.push(route.request().postDataJSON().request_id)
    if (ids.length > 1) return route.continue()
    expect((await route.fetch()).ok()).toBe(true)
    await route.fulfill({ status: 503, json: { error: { message: '回执丢失' } } })
  })
  const reads: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/api/revision?')) reads.push(req.url())
  })
  await reply.click()
  await expect(thread.getByRole('alert')).toHaveText('回执丢失')
  expect(reads).toHaveLength(0)
  await expect(input).not.toBeEditable()
  await expect(thread.locator('.actions button')).toHaveText(['取消', '重试回复'])
  await expect(thread.getByRole('button', { name: /修改标注|删除标注|标为已解决/ })).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(thread.locator('.reply p')).toHaveText('已调整')
  await expect(input).toHaveValue('已调整')
  await thread.getByRole('button', { name: '重试回复' }).click()
  await expect(input).toHaveCount(0)
  expect(ids[0]).toMatch(/^[a-f0-9]{24}$/)
  expect(ids).toEqual([ids[0], ids[0]])
  await thread.getByRole('button', { name: '标为已解决', exact: true }).click()
  await expect(thread.locator('.done')).toHaveText('已解决')
  expect(sample.cli('annotate', note.note_ref).annotations[0].replies).toMatchObject([
    { action: 'reply', text: '已调整' },
    { action: 'resolve' },
  ])
})

test('an identical CLI reply cannot acknowledge a failed browser submission', async ({ page, sample }) => {
  const note = sample.cli('annotate', sample.ref, 'index.html', '-m', '确认余票')
  await page.goto(note.url)
  const thread = page.locator('.thread')
  const input = thread.getByRole('textbox')
  await thread.getByRole('button', { name: '回复', exact: true }).click()
  await input.fill('确认')
  await page.route(
    '**/api/annotations',
    (route) => route.fulfill({ status: 503, json: { error: { message: '断网' } } }),
    { times: 1 },
  )
  await input.press('Enter')
  await expect(thread.getByRole('alert')).toHaveText('断网')
  sample.cli('annotate', note.note_ref, '-m', '确认')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(thread.locator('.reply p')).toHaveText('确认')
  await expect(input).toHaveValue('确认')
  await input.press('Enter')
  await expect(input).toHaveCount(0)
  await expect(thread.locator('.reply')).toHaveCount(2)
  expect(sample.cli('annotate', note.note_ref).annotations[0].replies).toHaveLength(2)
})

test('Enter retries the original reply and resolve, and a status-only retry sends no text', async ({
  page,
  sample,
}) => {
  const note = sample.cli('annotate', sample.ref, 'index.html', '-m', '请调整余票颜色')
  await page.goto(note.url)
  const thread = page.locator('.thread')
  const input = thread.getByRole('textbox')
  await thread.getByRole('button', { name: '回复', exact: true }).click()
  await input.fill('已提亮')
  const requests: string[] = []
  await page.route('**/api/annotations', async (route) => {
    requests.push(route.request().postData()!)
    if (requests.length === 2) {
      await expect(thread.locator('.actions button:disabled')).toHaveText(['取消', '重试 · 回复并标为已解决'])
      await page.keyboard.press('Escape')
      await page.keyboard.press('Enter')
    }
    if (requests.length % 2 === 0) return route.continue()
    expect((await route.fetch()).ok()).toBe(true)
    await route.abort()
  })
  await thread.getByRole('button', { name: '回复并标为已解决' }).click()
  const actions = thread.locator('.actions button')
  await expect(actions).toHaveText(['取消', '重试 · 回复并标为已解决'])
  await expect(input).not.toBeEditable()
  await expect(input).toHaveValue('已提亮')
  await expect(thread.getByRole('alert')).toHaveText('提交结果未确认，可安全重试')
  await page.keyboard.press('Enter')
  await expect(thread.locator('.done')).toHaveText('已解决')
  await thread.getByRole('button', { name: '重新打开' }).click()
  await expect(actions).toHaveText(['取消', '重试 · 重新打开'])
  await expect(thread.getByRole('button', { name: '重试 · 重新打开' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(thread.getByRole('button', { name: '标为已解决', exact: true })).toBeVisible()
  expect(requests).toEqual([requests[0], requests[0], requests[2], requests[2]])
  const [saved] = sample.cli('annotate', note.note_ref).annotations
  expect(saved.status).toBe('open')
  expect(saved.replies).toMatchObject([{ action: 'resolve', text: '已提亮' }, { action: 'reopen' }])
})

test('cancelling an unconfirmed reply ends the attempt without retrying or retracting it', async ({
  page,
  sample,
}) => {
  const note = sample.cli('annotate', sample.ref, 'index.html', '-m', '请确认')
  await page.goto(note.url)
  const thread = page.locator('.thread')
  const input = thread.getByRole('textbox')
  const reply = thread.getByRole('button', { name: '回复', exact: true })
  await page.route('**/api/annotations', (route) => route.abort(), { times: 1 })
  await thread.getByRole('button', { name: '标为已解决' }).click()
  await expect(thread.getByRole('button', { name: '重试 · 标为已解决' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(reply).toBeVisible()
  const ids: string[] = []
  await page.route('**/api/annotations', async (route) => {
    ids.push(route.request().postDataJSON().request_id)
    if (ids.length === 1) {
      expect((await route.fetch()).ok()).toBe(true)
      return route.abort()
    }
    return route.continue()
  })
  await reply.click()
  await input.fill('第一条')
  await input.press('Enter')
  await expect(thread.getByRole('alert')).toBeVisible()
  await thread.getByRole('button', { name: '取消' }).click()
  await expect(input).toHaveCount(0)
  await expect(thread.locator('.reply p')).toHaveText('第一条')
  expect(ids).toHaveLength(1)
  await reply.click()
  await expect(input).toBeEditable()
  await expect(input).toHaveValue('')
  await input.fill('第二条')
  await thread.getByRole('button', { name: '回复并标为已解决' }).click()
  await expect(thread.locator('.done')).toHaveText('已解决')
  expect(new Set(ids).size).toBe(2)
  expect(sample.cli('annotate', note.note_ref).annotations[0].replies).toMatchObject([
    { action: 'reply', text: '第一条' },
    { action: 'resolve', text: '第二条' },
  ])
})

test('a rejected reply can be corrected without cancelling the editor', async ({ page, sample }) => {
  const note = sample.cli('annotate', sample.ref, 'index.html', '-m', '请确认')
  await page.goto(note.url)
  const thread = page.locator('.thread')
  await thread.getByRole('button', { name: '回复', exact: true }).click()
  const input = thread.getByRole('textbox')
  await page.route(
    '**/api/annotations',
    (route) => route.fulfill({ status: 413, json: { error: { code: 'TOO_LARGE', message: '内容过长' } } }),
    { times: 1 },
  )
  await input.fill('需要精简')
  await input.press('Enter')
  await expect(thread.getByRole('alert')).toHaveText('内容过长')
  await expect(input).toBeEditable()
  await input.fill('好')
  await input.press('Enter')
  await expect(thread.locator('.reply p')).toHaveText('好')
})

test('live HTML and Markdown retain resource refresh when only the dependency changes', async ({
  page,
  sample,
}) => {
  const { url } = sample.cli('preview', sample.dir)
  await page.goto(url)
  const seat = page.frameLocator('iframe[title=Artifact]').locator('#night-seat')
  await expect(seat).toBeVisible()
  appendFileSync(join(sample.dir, 'style.css'), '\n#night-seat{color:rgb(12,34,56)!important}')
  await expect(seat).toHaveCSS('color', 'rgb(12, 34, 56)')
  await page.goto(`${url}?file=review.md`)
  const image = page.getByRole('img', { name: '夜间车票' })
  await image.scrollIntoViewIfNeeded()
  await expect(image).toHaveJSProperty('naturalWidth', 1120)
  writeFileSync(
    join(sample.dir, 'route.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="305" height="100"/>',
  )
  await expect(image).toHaveJSProperty('naturalWidth', 305)
})

test('each file shows the icon of its type', async ({ page, sample }) => {
  for (const name of ['Report.TSX', 'Dockerfile', 'tides.unknown']) writeFileSync(join(sample.dir, name), 'text')
  await page.goto(sample.cli('deliver', sample.dir).url)
  for (const [name, icon] of Object.entries({
    'index.html': 'html',
    'Report.TSX': 'typescript-react',
    Dockerfile: 'docker',
    'tides.unknown': 'file',
  })) {
    const use = page.getByRole('button', { name: `打开 ${name}` }).locator('use')
    await expect(use).toHaveAttribute('href', `/file-icons.svg#${icon}`)
    await expect.poll(() => use.evaluate((el: SVGUseElement) => el.getBBox().width)).toBeGreaterThan(0)
  }
})
