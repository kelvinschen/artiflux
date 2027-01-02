import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from './fixtures.ts'

test('the work title and version stay centered over the reader between the brand and tools', async ({
  page,
  sample,
}) => {
  const dir = join(sample.dir, '../long-title')
  cpSync(sample.dir, dir, { recursive: true })
  const title = '湖畔快线周五夜间改乘原型评审与验收报告'.repeat(4)
  const { url } = sample.lib.deliver(dir, { name: 'long-title', title })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(url)
  const wordmark = page.locator('.toolbar .wordmark')
  await expect(wordmark).toBeVisible()
  await expect(page.locator('.toolbar h1')).toHaveText(title)
  const box = async (selector: string) => (await page.locator(selector).boundingBox())!
  for (const width of [1280, 980, 320]) {
    await page.setViewportSize({ width, height: 760 })
    if (width === 980) await page.locator('.talk').click()
    if (width === 320) await expect(wordmark).toBeHidden()
    const [stage, brand, about, tools] = await Promise.all(
      ['.stage', '.brand', '.about', '.toolbar .tools'].map(box),
    )
    expect(about.x + about.width / 2).toBeCloseTo(stage.x + stage.width / 2, 0)
    expect(brand.x + brand.width).toBeLessThan(about.x)
    expect(about.x + about.width).toBeLessThan(tools.x)
    await expect(page.getByLabel('切换版本 v1')).toBeInViewport({ ratio: 1 })
  }
})

test('view and annotation controls float in place over the full page', async ({ page, sample }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  cpSync('tests/browser/two-colors.webm', join(sample.dir, 'colors.webm'))
  writeFileSync(
    join(sample.dir, 'artiflux.json'),
    JSON.stringify({
      views: [
        { title: 'Brief', path: 'review.md' },
        { title: 'Prototype v2', path: 'index.html' },
        { title: 'Video', path: 'colors.webm' },
      ],
    }),
  )
  const { url } = sample.cli('deliver', sample.dir)
  await page.goto(url)
  const stage = page.locator('.stage')
  const views = page.locator('.views')
  const mark = page.locator('.capsule')
  for (const width of [1280, 320]) {
    const positions = () =>
      page.locator('.dock').evaluate((dock, inline) => {
        const { x, width, bottom } = dock.getBoundingClientRect()
        const mark = dock.querySelector('.capsule')!.getBoundingClientRect()
        return {
          center: x + width / 2,
          bottom,
          mark: [mark.y, mark.width, mark.height],
          inlineWidth: inline && width,
        }
      }, width === 1280)
    async function choose(title: string) {
      if (width === 320) await page.getByLabel(/^切换入口 /).click()
      await page.getByRole('button', { name: title, exact: true }).click()
    }
    await page.setViewportSize({ width, height: 760 })
    await expect(page.locator('.prose h1')).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    const before = await positions()
    const brief = (await views.boundingBox())!
    expect(brief.x + brief.width).toBeLessThan((await mark.boundingBox())!.x)
    await choose('Prototype v2')
    await expect(page.frameLocator('iframe').locator('h1')).toBeVisible()
    expect(await page.locator('iframe').boundingBox()).toEqual(await stage.boundingBox())
    expect(await positions()).toEqual(before)
    const prototype = (await views.boundingBox())!
    if (width === 320) expect(prototype.width).toBeGreaterThan(brief.width)
    await mark.hover()
    expect(await views.boundingBox()).toEqual(prototype)
    const expanded = (await mark.boundingBox())!
    expect(expanded.x + expanded.width).toBeLessThan(width)
    await page.mouse.move(0, 0)
    await choose('Video')
    await expect(page.getByLabel('播放位置')).toBeEnabled()
    expect(await positions()).toEqual(before)
    const timeline = (await page.locator('.timeline').boundingBox())!
    expect(timeline.y).toBeGreaterThan(before.bottom)
    await choose('Brief')
    await expect(page.locator('.prose h1')).toBeVisible()
    expect(await positions()).toEqual(before)
    await expect.poll(() => views.boundingBox()).toEqual(brief)
  }
})

function writeViews(dir: string, length: number) {
  const views = Array.from({ length }, (_, i) => ({ title: `方案 ${i + 1}`, path: `${i + 1}.md` }))
  for (const { path, title } of views) writeFileSync(join(dir, path), title)
  writeFileSync(join(dir, 'artiflux.json'), JSON.stringify({ views }))
}

test('left and right cycle views from the page, folded handle and picker without moving the dock', async ({
  page,
  sample,
}) => {
  writeViews(sample.dir, 5)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(sample.cli('deliver', sample.dir).url)
  const handle = page.locator('.dock-handle')
  const picker = page.locator('.views-picker')
  const count = picker.locator('small')
  await expect(count).toHaveText('1/5')
  await page.evaluate(() => document.fonts.ready)
  const start = (await handle.boundingBox())!
  await page.keyboard.press('ArrowLeft')
  await expect(count).toHaveText('5/5')
  await handle.click()
  await expect(handle).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.press('ArrowRight')
  await expect(count).toBeVisible()
  await expect(count).toHaveText('1/5')
  await expect.poll(() => handle.boundingBox()).toEqual(start)
  await handle.press('Shift+ArrowLeft')
  expect((await handle.boundingBox())!.x).toBeCloseTo(start.x - 32)
  await expect(count).toHaveText('1/5')
  await picker.press('ArrowRight')
  await expect(count).toHaveText('2/5')
  await expect(picker).toBeFocused()
  await picker.click()
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.options [aria-current]')).toHaveText('方案 2')
})

test('four short views fit inline and the fifth switches to a numbered menu', async ({ page, sample }) => {
  writeViews(sample.dir, 4)
  await page.goto(sample.cli('deliver', sample.dir).url)
  await expect(page.locator('.views-list button')).toHaveCount(4)
  await expect(page.locator('.views-list svg')).toHaveCount(0)
  await expect(page.locator('.views-picker')).toBeHidden()

  writeViews(sample.dir, 5)
  await page.goto(sample.cli('deliver', sample.dir).url)
  const picker = page.locator('.views-picker')
  await expect(picker.locator('small')).toHaveText('1/5')
  await page.evaluate(() => document.fonts.ready)
  const [count, name, arrow] = await picker
    .locator(':scope > *')
    .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect()))
  expect(name.left - count.right).toBeCloseTo(4)
  expect(arrow.left - name.right).toBeCloseTo(4)
  await picker.click()
  await expect(page.locator('.options .option')).toHaveCount(5)
  await expect(page.locator('.options svg')).toHaveCount(1)
  await expect(page.locator('.options [aria-current] .lucide-check')).toBeVisible()
})

test('the view strip and menu distinguish JSON from CSV and TSV', async ({ page, sample }) => {
  const views = [
    { title: '余票', path: 'availability.json' },
    { title: '班次', path: 'departures.csv' },
    { title: '票价', path: 'prices.tsv' },
  ]
  writeFileSync(join(sample.dir, 'prices.tsv'), '班次\t票价\nA\t38')
  writeFileSync(join(sample.dir, 'artiflux.json'), JSON.stringify({ views }))
  await page.goto(sample.cli('deliver', sample.dir).url)
  async function checkIcons(selector: string) {
    const group = page.locator(selector)
    const json = group.getByRole('button', { name: '余票' })
    await expect(json.locator('.lucide-braces')).toBeVisible()
    await expect(group.locator('.lucide-table-2')).toHaveCount(2)
  }
  await checkIcons('.views-list')
  await page.setViewportSize({ width: 390, height: 760 })
  await page.locator('.views-picker').click()
  await checkIcons('.options')
})

test('the view picker springs between real title widths and caps long names at ten em', async ({
  page,
  sample,
}) => {
  const short = '验收说明'
  const long = '末班车售罄以后的候补与改签规则'
  const views = [
    { title: short, path: 'review.md' },
    { title: long, path: 'index.html' },
  ]
  writeFileSync(join(sample.dir, 'artiflux.json'), JSON.stringify({ views }))
  await page.goto(sample.cli('deliver', sample.dir).url)
  const picker = page.locator('.views-picker')
  await expect(picker).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const dock = page.locator('.dock')
  const start = (await dock.boundingBox())!
  const travel = await dock.evaluateHandle((node) => {
    const widths: number[] = []
    const title = node.querySelector('.view-title')!
    title.addEventListener('transitionrun', () => {
      // A busy frame can deliver transitionrun after the spring reaches its target.
      const [spring] = title.getAnimations()
      spring.currentTime = Number(spring.effect!.getTiming().duration) / 4
      widths.push(node.getBoundingClientRect().width)
    })
    return widths
  })
  await picker.click()
  await page.getByRole('button', { name: long, exact: true }).click()
  const title = picker.locator('.truncate')
  await expect
    .poll(() => title.evaluate((el) => el.clientWidth / parseFloat(getComputedStyle(el).fontSize)))
    .toBe(10)
  await expect(title).toHaveCSS('text-overflow', 'ellipsis')
  expect(await title.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
  await picker.evaluate(async (el) => {
    await Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished))
  })
  const end = (await dock.boundingBox())!
  expect(end.x + end.width / 2).toBeCloseTo(start.x + start.width / 2)
  await picker.click()
  await page.getByRole('button', { name: short, exact: true }).click()
  await expect.poll(() => travel.jsonValue()).toHaveLength(2)
  await expect.poll(() => dock.boundingBox()).toEqual(start)
  for (const width of await travel.jsonValue()) {
    expect(width).toBeGreaterThan(start.width)
    expect(width).toBeLessThan(end.width)
  }
})

test('the View and mark capsules share one axis and leave the page clickable between them', async ({
  page,
  sample,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(sample.url)
  await expect(page.locator('.views-list .lucide-file-text')).toBeVisible()
  await expect(page.locator('.views-list .lucide-app-window')).toBeVisible()
  const box = async (selector: string) => (await page.locator(selector).boundingBox())!
  const action = page.locator('.capsule')
  for (const title of ['验收说明', '选票原型']) {
    await page.getByRole('button', { name: title }).click()
    await action.click()
    await expect(action).toHaveAttribute('aria-pressed', 'true')
    const dock = await box('.dock')
    const handle = await box('.dock-handle')
    const views = await box('.views')
    const selected = await box('.view-indicator')
    const mark = await box('.capsule')
    const inset = handle.x - dock.x
    expect(inset).toBeCloseTo(8)
    for (const part of [handle, views, selected]) {
      expect(part.y - dock.y).toBeCloseTo(inset)
      expect(dock.y + dock.height - part.y - part.height).toBeCloseTo(inset)
    }
    expect(views.x - handle.x - handle.width).toBeCloseTo(inset)
    const gap = mark.x - views.x - views.width - inset
    expect(gap).toBeCloseTo(12)
    expect(mark.y).toBeCloseTo(dock.y)
    expect(mark.height).toBeCloseTo(dock.height)
    expect(mark.x + mark.width).toBeCloseTo(dock.x + dock.width)
    expect(
      await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('.dock') === null, {
        x: mark.x - gap / 2,
        y: mark.y + mark.height / 2,
      }),
    ).toBe(true)
    await page.keyboard.press('Escape')
  }
  await page.setViewportSize({ width: 320, height: 680 })
  const title = page.locator('.views-picker .truncate')
  await expect(title).toBeVisible()
  expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.locator('.views-picker').click()
  await expect(page.locator('.options .lucide-file-text')).toBeVisible()
  await expect(page.locator('.options [aria-current] .lucide-app-window')).toBeVisible()
  await expect(page.locator('.options [aria-current] .lucide-check')).toBeVisible()
})

test('the mark icon turns in place and the shortcut follows the mode', async ({ page, sample }) => {
  await page.goto(`${sample.url}?view=index.html`)
  const action = page.locator('.capsule')
  const hint = action.locator('kbd')
  await expect(action).toHaveAccessibleName('点选页面元素 标注')
  await expect(hint).toHaveText('A')
  await page.evaluate(() => document.fonts.ready)
  const mark = (await action.boundingBox())!
  const icon = (await action.locator('.glyph').boundingBox())!
  const copy = (await action.locator('.mark-label').boundingBox())!
  expect(copy.x - icon.x - icon.width).toBeCloseTo(8)
  expect(Math.abs(copy.x + copy.width / 2 - mark.x - mark.width / 2)).toBeLessThanOrEqual(2)
  const font = await hint.evaluate((el) => getComputedStyle(el).font)
  await expect(hint).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  const centers = await action.evaluateHandle((button) => {
    const points = new Set<string>()
    let frame: number
    function read() {
      const { x, y, width, height } = button.querySelector('.mark-cross')!.getBoundingClientRect()
      const label = button.querySelector('.mark-label')!.getBoundingClientRect()
      points.add([x + width / 2, y + height / 2, label.x, label.y].map((n) => n.toFixed(2)).join())
      frame = requestAnimationFrame(read)
    }
    read()
    return () => {
      cancelAnimationFrame(frame)
      return [...points]
    }
  })
  const settle = () =>
    action.evaluate(async (button) => {
      await Promise.all(button.getAnimations({ subtree: true }).map((a) => a.finished))
    })
  await action.hover()
  await page.mouse.down()
  await page.mouse.up()
  await expect(action).toHaveAccessibleName('点选页面元素 标注中')
  await settle()
  await expect(hint).toHaveText('Esc')
  await expect(hint).toHaveCSS('font', font)
  await expect(hint).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await page.keyboard.press('Escape')
  await expect(action).toHaveAccessibleName('点选页面元素 标注')
  await settle()
  await expect(hint).toHaveText('A')
  expect(await centers.evaluate((stop) => stop())).toHaveLength(1)
})

test('one slider travels between the view labels in both directions', async ({ page, sample }) => {
  await page.goto(sample.url)
  await expect(page.locator('.prose h1')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const slider = page.locator('.view-indicator')
  const travel = await slider.evaluateHandle((node) => {
    const movements: number[] = []
    node.addEventListener('transitionrun', () => movements.push(node.getBoundingClientRect().left))
    return movements
  })
  for (const [i, name] of ['选票原型', '验收说明'].entries()) {
    const button = page.getByRole('button', { name, exact: true })
    await button.click()
    await expect.poll(() => travel.jsonValue()).toHaveLength(i + 1)
    await expect.poll(() => slider.boundingBox()).toEqual(await button.boundingBox())
  }
})

const gallery = `<!doctype html>
<script>
const start=localStorage.getItem('draft')
const result=window.artiflux?.getResult('selection')
</script>
<body>
<div id="draft"></div>
<div id="saved"></div>
<button id="choose">选择照片</button>
<button style="position:fixed;bottom:0;left:50%;transform:translateX(-50%);height:48px;" id="finish">完成选片</button>
<output></output>
<script>
document.querySelector('#draft').textContent=start??'尚未选择'
result?.then(value=>document.querySelector('#saved').textContent=JSON.stringify(value))
document.querySelector('#choose').onclick=()=>{
  localStorage.setItem('draft','这台设备的 24 张')
  localStorage.test=42
}
document.querySelector('#finish').onclick=async()=>{
  const ok=await window.artiflux.submit('selection',Array.from({length:24},(_,i)=>i+1))
  document.querySelector('output').textContent=ok?'已提交':'请重试'
}
</script>`

test('the idle dock shrinks to its real hit area and wakes on hover or the mark shortcut', async ({
  page,
  sample,
}) => {
  await page.goto(`${sample.url}?view=index.html`)
  const dock = page.getByLabel('悬浮功能区')
  const handle = page.locator('.dock-handle')
  await expect(handle).toHaveAttribute('aria-expanded', 'true')
  await page.evaluate(() => document.fonts.ready)
  const stage = (await page.locator('.stage').boundingBox())!
  const open = (await dock.boundingBox())!
  const control = (await handle.boundingBox())!
  expect(stage.y + stage.height - open.y - open.height).toBeCloseTo(12)
  await expect(dock).toHaveCSS('height', `${control.height}px`, { timeout: 7000 })
  const mini = (await dock.boundingBox())!
  expect(mini.width).toBeLessThan(open.width / 3)
  expect(mini.x + mini.width / 2).toBeCloseTo(open.x + open.width / 2)
  expect(mini.y + mini.height / 2).toBeCloseTo(open.y + open.height / 2)
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x + 25, y + 25)?.tagName, open)).toBe(
    'IFRAME',
  )
  await handle.hover()
  await expect(handle).toHaveAttribute('aria-expanded', 'true')
  await expect.poll(() => dock.boundingBox()).toEqual(open)
  await handle.click()
  await page.mouse.move(0, 0)
  await expect(dock).toHaveCSS('height', `${control.height}px`)
  await page.keyboard.press('a')
  await expect(page.locator('.capsule')).toHaveAttribute('aria-pressed', 'true')
  await expect(handle).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Escape')
  await handle.focus()
  await page.keyboard.press('Shift+ArrowUp')
  expect((await dock.boundingBox())!.y).toBeLessThan(open.y)
  await page.keyboard.press('Home')
  await expect.poll(() => dock.boundingBox()).toEqual(open)
})

test('a moved dock stays put across views and leaves a fixed page action available for annotation', async ({
  page,
  sample,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  writeFileSync(join(sample.dir, 'index.html'), gallery)
  const { url, id } = sample.cli('deliver', sample.dir)
  await page.goto(`${url}?view=index.html`)
  const dock = page.getByLabel('悬浮功能区')
  const handle = page.locator('.dock-handle')
  const finish = page.frameLocator('iframe').getByText('完成选片')
  await expect(finish).toBeVisible()
  const button = (await finish.boundingBox())!
  expect(
    await page.evaluate(
      ({ x, y, width, height }) => !!document.elementFromPoint(x + width / 2, y + height / 2)?.closest('.dock'),
      button,
    ),
  ).toBe(true)
  await handle.hover()
  await page.mouse.down()
  await expect(page.locator('iframe')).toHaveCSS('pointer-events', 'none')
  await page.mouse.move(68, 152)
  await page.mouse.up()
  await expect(page.locator('iframe')).toHaveCSS('pointer-events', 'auto')
  const moved = (await dock.boundingBox())!
  expect(moved.y).toBeLessThan(button.y - moved.height)
  await page.getByRole('button', { name: '验收说明' }).click()
  await expect(page.locator('.prose h1')).toBeVisible()
  expect(await dock.boundingBox()).toEqual(moved)
  await page.getByRole('button', { name: '选票原型' }).click()
  await page.locator('.capsule').click()
  await handle.dragTo(page.locator('.stage'), { targetPosition: { x: 380, y: 230 } })
  await expect(page.locator('.capsule')).toHaveAttribute('aria-pressed', 'true')
  await finish.click()
  const editor = page.getByLabel('标注意见')
  await editor.fill('完成前显示已选的数量')
  await editor.press('Control+Enter')
  await expect(editor).toHaveCount(0)
  const feedback = sample.cli('annotate', id)
  expect(feedback.annotations[0].positions[0]).toMatchObject({ quote: '完成选片' })
  expect(feedback.results).toEqual([])
})

test.describe('touch dock', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 760 } })
  test('each opening brings the current view into focus', async ({ page, sample }) => {
    writeViews(sample.dir, 12)
    const { url } = sample.cli('deliver', sample.dir)
    await page.setViewportSize({ width: 360, height: 520 })
    await page.goto(`${url}?view=12.md`)
    const picker = page.locator('.views-picker')
    const menu = page.getByRole('dialog', { name: '切换入口' })
    const current = menu.locator('[aria-current]')
    await expect(picker.locator('small')).toHaveText('12/12')
    await picker.tap()
    await expect(current).toHaveText('方案 12')
    await expect(current).toBeFocused()
    await expect(current).toBeInViewport({ ratio: 1 })
    await menu.getByText('方案 7').tap()
    await expect(picker.locator('small')).toHaveText('7/12')
    await picker.tap()
    await expect(current).toHaveText('方案 7')
    await expect(current).toBeFocused()
    await menu.evaluate((el) => {
      el.scrollTop = 0
    })
    await page.keyboard.press('Escape')
    await picker.press('Enter')
    await expect(current).toBeFocused()
    await expect
      .poll(() =>
        current.evaluate((el) => {
          const row = el.getBoundingClientRect()
          const list = el.parentElement!.getBoundingClientRect()
          return Math.abs(row.y + row.height / 2 - list.y - list.height / 2)
        }),
      )
      .toBeLessThan(1)
  })

  test('the collapsed control can be dragged or tapped without a hover', async ({ page, sample }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(`${sample.url}?view=index.html`)
    const handle = page.locator('.dock-handle')
    await handle.tap()
    await expect(handle).toHaveAttribute('aria-expanded', 'false')
    const { x, y, width, height } = (await handle.boundingBox())!
    const touch = await page.context().newCDPSession(page)
    const start = { x: x + width / 2, y: y + height / 2 }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] })
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 8, y: start.y - 250 }] })
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect(handle).toHaveAttribute('aria-expanded', 'false')
    expect((await handle.boundingBox())!.y).toBeLessThan(y - 200)
    await handle.tap()
    await expect(handle).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByLabel('切换入口 选票原型')).toBeVisible()
    const mark = page.locator('.capsule')
    const glyph = mark.locator('.glyph')
    const before = await glyph.boundingBox()
    await mark.tap()
    await expect(mark).toHaveAttribute('aria-pressed', 'true')
    await expect(mark.locator('kbd')).toBeHidden()
    expect(await glyph.boundingBox()).toEqual(before)
    await mark.tap()
    await expect(mark).toHaveAttribute('aria-pressed', 'false')
    await page.setViewportSize({ width: 320, height: 550 })
    await expect(page.getByLabel('悬浮功能区')).toBeInViewport({ ratio: 1 })
    await page.clock.install()
    await page.getByLabel(/^切换入口 /).tap()
    await page.clock.fastForward(4000)
    await expect(handle).toHaveAttribute('aria-expanded', 'true')
    await page.getByRole('button', { name: '验收说明' }).tap()
    await expect(page.locator('.prose h1')).toBeVisible()
  })
})

test('the first script can read device drafts across views and versions, separately from shared results', async ({
  page,
  browser,
  sample,
}) => {
  const dir = join(sample.dir, '..', 'picks')
  mkdirSync(dir)
  for (const file of ['index.html', 'b.html']) writeFileSync(join(dir, file), gallery)
  writeFileSync(
    join(dir, 'artiflux.json'),
    JSON.stringify({
      views: [
        { title: '方案 A', path: 'index.html' },
        { title: '方案 B', path: 'b.html' },
      ],
    }),
  )
  const first = sample.cli('deliver', dir, '--name', 'picks')
  const requests: string[] = []
  page.on('request', (r) => requests.push(r.url() + (r.postData() ?? '')))
  await page.goto(first.url)
  const guest = page.frameLocator('iframe')
  await expect(guest.locator('#saved')).toHaveText('null')
  await guest.getByText('选择照片').click()
  await page.getByRole('button', { name: '方案 B' }).click()
  await expect(guest.locator('#draft')).toHaveText('这台设备的 24 张')
  expect(
    await guest
      .locator('body')
      .evaluate(() => [localStorage.length, localStorage.getItem('test'), localStorage.key(0)]),
  ).toEqual([2, '42', 'draft'])
  await page.getByText('方案 A').click()
  await expect(guest.locator('#draft')).toHaveText('这台设备的 24 张')
  await page.reload()
  await expect(guest.locator('#draft')).toHaveText('这台设备的 24 张')
  expect(requests.join(' ')).not.toContain('这台设备')
  expect(sample.cli('annotate', 'picks').results).toEqual([])
  const handle = page.getByRole('button', { name: '收起功能区' })
  await handle.dragTo(page.locator('.stage'), { targetPosition: { x: 72, y: 96 } })
  await expect(handle).toHaveAttribute('aria-expanded', 'true')
  await guest.getByText('完成选片').click()
  await expect(guest.locator('output')).toHaveText('已提交')
  const selection = Array.from({ length: 24 }, (_, i) => i + 1)
  expect(sample.cli('annotate', 'picks').results).toMatchObject([
    { ref: first.ref, target: 'index.html', key: 'selection', payload: selection },
  ])
  writeFileSync(join(dir, 'index.html'), `${gallery}<style>button{color:green}</style>`)
  const second = sample.cli('deliver', dir)
  await page.goto(second.url)
  await expect(guest.locator('#draft')).toHaveText('这台设备的 24 张')
  const other = await browser.newPage()
  try {
    await other.goto(`${second.url}?view=b.html`)
    const mobile = other.frameLocator('iframe')
    await expect(mobile.locator('#draft')).toHaveText('尚未选择')
    await expect(mobile.locator('#saved')).toHaveText(JSON.stringify(selection))
    expect(
      await mobile.locator('body').evaluate(async () => {
        const sdk = Reflect.get(window, 'artiflux')
        await Promise.all([sdk.submit('selection', [9, 12]), sdk.submit('v2', { star: 9 })])
        return Promise.all([sdk.getResult('selection'), sdk.getResult('v2')])
      }),
    ).toEqual([[9, 12], { star: 9 }])
    expect(sample.cli('annotate', 'picks').results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ref: second.ref, target: 'b.html', key: 'selection', payload: [9, 12] }),
        expect.objectContaining({ key: 'v2', payload: { star: 9 } }),
      ]),
    )
  } finally {
    await other.close()
  }
  await page.goto(`${sample.url}?view=index.html`)
  await expect(guest.locator('body')).toBeVisible()
  expect(await guest.locator('body').evaluate(() => localStorage.getItem('draft'))).toBeNull()
  await page.goto(`${first.url}/v1`)
  await expect(guest.locator('#saved')).toHaveText('[9,12]')
  await guest.locator('body').evaluate(() => localStorage.clear())
  await page.reload()
  await expect(guest.locator('#draft')).toHaveText('尚未选择')
})
