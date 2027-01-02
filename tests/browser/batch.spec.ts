import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from './fixtures.ts'

test('stage picks across files, edit, discard and complete on the pinned version', async ({ page, sample }) => {
  await page.goto(`${sample.lib.origin}/a/night-review`)
  await expect(page).toHaveURL(sample.url)
  await page.getByRole('button', { name: '选票原型' }).click()
  await expect(page.getByRole('button', { name: '分享到团队' })).toHaveCount(0)
  await page.locator('.capsule').click()
  await page.frameLocator('iframe[title=Artifact]').locator('#night-seat').click()
  const editor = page.getByLabel('标注意见')
  await editor.fill('余票颜色')
  await editor.press('Enter')
  await expect(page.getByRole('button', { name: '提交 1' })).toBeVisible()
  await page.getByRole('button', { name: '验收说明' }).click()
  await page.locator('.capsule').click()
  await page.locator('.prose h1').click()
  await editor.fill('调整标题')
  await editor.press('Enter')
  await page.getByRole('button', { name: '标注', exact: true }).click()
  const first = page.getByRole('textbox', { name: '暂存标注 1' })
  await first.fill('请提亮余票')
  const remark = page.getByLabel('直接写一条')
  await page.getByRole('tab', { name: /只看本页/ }).click()
  await expect(remark).toHaveAccessibleDescription('关于 验收说明')
  await remark.fill('临时文件意见')
  await page.getByRole('button', { name: '选票原型' }).click()
  await expect(remark).toHaveAccessibleDescription('关于 验收说明')
  await page.locator('.remark').getByRole('button', { name: '标注', exact: true }).click()
  await expect(page.locator('.draft-note').last()).toContainText('验收说明')
  await expect(remark).toHaveAccessibleDescription('关于 选票原型')
  await page.getByRole('button', { name: '删除暂存标注 3' }).click()
  await remark.fill(' ')
  await page.getByRole('tab', { name: /^未解决/ }).click()
  await expect(page.locator('#remark-about')).toContainText('整个版本')
  await remark.fill('先讨论，不要改')
  expect(sample.cli('annotate', sample.ref).annotations).toEqual([])
  writeFileSync(join(sample.dir, 'extra.md'), '# 新版本')
  const v2 = sample.lib.deliver(sample.dir)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText('最新 v2')).toBeVisible()
  await expect(first).toHaveValue('请提亮余票')
  await page.getByRole('button', { name: '提交 3' }).click()
  await expect(page.locator('.capsule')).toHaveAttribute('aria-pressed', 'false')
  await expect(first).toHaveCount(0)
  await expect(remark).toHaveValue('')
  const saved = sample.cli('annotate', sample.ref).annotations
  expect(saved.map((n) => [n.id, n.target, n.text])).toEqual([
    ['1', 'index.html', '请提亮余票'],
    ['2', 'review.md', '调整标题'],
    ['3', undefined, '先讨论，不要改'],
  ])
  expect(saved[0].positions[0]).toMatchObject({ quote: '余 8 张' })
  expect(sample.cli('annotate', v2.ref).annotations).toEqual([])
  expect(sample.lib.catalog.inputs(v2.id, 0).inputs).toMatchObject([
    { ref: sample.ref, type: 'note', notes: [{}, {}, {}] },
  ])
})

test('pausing preserves the picks until the reviewer finishes from the capsule', async ({ page, sample }) => {
  await page.goto(`${sample.url}?file=review.md`)
  const mark = page.locator('.capsule')
  const dock = page.locator('.dock')
  const editor = page.getByLabel('标注意见')
  await mark.click()
  await page.locator('.prose h1').click()
  await editor.fill('调整标题')
  await expect(dock).toHaveCSS('opacity', '0')
  await expect(page.getByRole('button', { name: '提交', exact: true })).toBeEnabled()
  await page.getByRole('form', { name: '添加标注' }).getByRole('button', { name: '标注', exact: true }).click()
  await expect(mark).toHaveAccessibleName('提交 1')
  await page.locator('.prose li').first().click()
  await editor.fill('这条先不发')
  await editor.press('Escape')
  await expect(mark).toHaveAccessibleName('提交 1')
  await page.keyboard.press('Escape')
  await expect(mark).toHaveAccessibleName('标注 1')
  await page.getByRole('button', { name: '选票原型' }).click()
  await expect(mark).toHaveAccessibleName('标注 1')
  const guest = page.frameLocator('iframe[title=Artifact]')
  await guest.locator('[value=revise]').check()
  await mark.click()
  await guest.locator('#night-seat').click()
  await editor.fill('余票太暗')
  await editor.press('Shift+Enter')
  await page.keyboard.insertText('建议提亮')
  await expect(dock).toHaveCSS('opacity', '0')
  await expect(page.getByRole('button', { name: '提交 2' })).toBeEnabled()
  const reveal = dock.evaluate(async (node) => {
    const frames = []
    while (node.isConnected) {
      const opacity = Number(getComputedStyle(node).opacity)
      frames.push({ opacity, width: node.getBoundingClientRect().width })
      if (opacity === 1) break
      await new Promise(requestAnimationFrame)
    }
    return frames
  })
  await editor.press('Enter')
  await expect(mark).toHaveAccessibleName('提交 2')
  const frames = await reveal
  expect(frames.some(({ opacity }) => opacity > 0 && opacity < 1)).toBe(true)
  expect(frames.at(-1)!.width).toBeGreaterThan(frames[0].width)
  await expect(mark.locator('.note-count')).toHaveCSS('opacity', '1')
  expect(sample.cli('annotate', sample.ref).annotations).toEqual([])
  const before = await mark.boundingBox()
  await mark.click()
  await expect(mark).toHaveAttribute('aria-pressed', 'false')
  await expect(mark.locator('svg.lucide-check')).toBeVisible()
  await expect(mark).toHaveAccessibleName('点选页面元素 标注')
  expect(await mark.boundingBox()).toEqual(before)
  await guest.locator('[value=accept]').check()
  const { catalog } = sample.lib
  expect(catalog.inputs(catalog.find('night-review').id, 0).inputs).toMatchObject([
    {
      type: 'note',
      notes: [
        { target: 'review.md', text: '调整标题' },
        { target: 'index.html', text: '余票太暗\n建议提亮' },
      ],
    },
  ])
})

test('invalid submissions keep the drafts and a lost batch receipt retries exactly once', async ({
  page,
  sample,
}) => {
  await page.goto(`${sample.url}?view=index.html`)
  await page.getByRole('button', { name: '标注', exact: true }).click()
  const remark = page.getByLabel('直接写一条')
  const first = page.getByRole('textbox', { name: '暂存标注 1' })
  await remark.fill('标题')
  await remark.press('Enter')
  await remark.fill('第二条')
  const finish = page.getByRole('button', { name: '提交 2' })
  await page.route(
    '**/api/complete',
    (route) => route.fulfill({ status: 400, json: { error: { code: 'INVALID_TARGET', message: '选区无效' } } }),
    { times: 1 },
  )
  await finish.click()
  await expect(page.getByRole('alert')).toHaveText('选区无效')
  await expect(first).toHaveValue('标题')
  await expect(remark).toHaveValue('第二条')
  await first.fill('标题太小')
  let sent: string | null = null
  await page.route('**/api/complete', async (route) => {
    if (sent) {
      expect(route.request().postData()).toBe(sent)
      return route.continue()
    }
    sent = route.request().postData()
    expect((await route.fetch()).ok()).toBeTruthy()
    return route.abort()
  })
  await finish.click()
  await expect(remark).not.toBeEditable()
  await expect(first).not.toBeEditable()
  await page.getByRole('button', { name: '重试 2' }).click()
  await expect(first).toHaveCount(0)
  expect(sample.cli('annotate', sample.ref).annotations.map((n) => n.text)).toEqual(['标题太小', '第二条'])
  expect(sample.lib.catalog.inputs(sample.lib.catalog.find('night-review').id, 0).inputs).toHaveLength(1)
})
