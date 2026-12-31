import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, submitNote, test } from './fixtures.ts'

test('a sandboxed page runs its own modules, data and fonts, and names what is missing', async ({
  page,
  sample,
}) => {
  const put = (path: string, text: string) => writeFileSync(join(sample.dir, path), text)
  mkdirSync(join(sample.dir, 'js'))
  copyFileSync('src/web/ui/fonts/geist.woff2', join(sample.dir, 'geist.woff2'))
  put('js/value.js', 'export const value = "module"')
  put(
    'js/app.js',
    `import { value } from './value.js'
     localStorage.setItem('theme', 'dark')
     const { rows } = await (await fetch('../js/data.json')).json()
     const [font] = await document.fonts.load('16px Local')
     document.querySelector('p').textContent = [value, rows, font.family, localStorage.getItem('theme')].join(' ')`,
  )
  // A page resolves fetch against itself, not against the module.
  put('js/data.json', '{"rows":3}')
  mkdirSync(join(sample.dir, 'app'))
  put(
    'app/index.html',
    `<!doctype html><style>@font-face{font-family:Local;src:url(../geist.woff2)}</style>
     <p>empty</p><img src="gone.png"><a href="https://example.com/">outside</a>
     <script type="module" src="../js/app.js"></script>`,
  )
  const { url } = sample.cli('deliver', sample.dir, '--file', 'app/index.html')
  await page.goto(url)
  const guest = page.frameLocator('iframe[title=Artifact]')
  await expect(guest.locator('p')).toHaveText('module 3 Local dark')
  await expect(page.locator('.blocked summary')).toContainText('1 项')
  await guest.getByText('outside').click()
  await expect(page.locator('.blocked summary')).toContainText('2 项')
  await page.locator('.blocked summary').click()
  await expect(page.locator('.blocked')).toContainText('https://example.com/')
  await expect(guest.locator('p')).toHaveText('module 3 Local dark')
})

test('a note names the page on screen after a link moved the frame', async ({ page, sample }) => {
  writeFileSync(
    join(sample.dir, 'index.html'),
    '<!doctype html><h1>First</h1><a href="detail page.html?id=3">next</a>',
  )
  writeFileSync(
    join(sample.dir, 'detail page.html'),
    '<!doctype html><h1>Second</h1><script>document.querySelector("h1").append(location.search)</script>',
  )
  const { ref, url } = sample.cli('deliver', sample.dir)
  await page.goto(url)
  const guest = page.frameLocator('iframe[title=Artifact]')
  await guest.getByText('next').click()
  await expect(page.getByRole('button', { name: '打开 detail page.html' })).toHaveAttribute('aria-current', 'true')
  // The frame keeps the address the link asked for.
  await expect(guest.locator('h1')).toHaveText('Second?id=3')
  await page.locator('.capsule').click()
  await guest.locator('h1').click()
  await page.getByLabel('标注意见').fill('第二页的标题')
  await submitNote(page)
  await expect(page.getByRole('status').filter({ hasText: '已提交' })).toBeVisible()
  const [note] = sample.cli('annotate', ref).annotations
  expect(note.target).toBe('detail page.html')
  await page.getByRole('button', { name: '打开 index.html' }).click()
  await expect(guest.locator('h1')).toHaveText('First')
})

test('an open window follows the agent, leads with old notes and takes remarks without a selection', async ({
  page,
  sample,
}) => {
  const note = sample.cli('annotate', sample.ref, 'review.md:5', '-m', '余票太暗')
  await page.goto(`${sample.url}?file=review.md`)
  await page.getByRole('button', { name: /^标注( ·|$)/ }).click()
  const thread = page.locator('.thread')
  await expect(thread).toContainText('cli · ')
  await expect(thread.getByRole('button', { name: '删除标注' })).toHaveCount(0)
  // No focus change here: the reviewer simply keeps looking.
  sample.cli('annotate', note.note_ref, '--resolve', '-m', '已提亮')
  await expect(thread.locator('.reply p')).toHaveText('已提亮', { timeout: 9000 })
  await expect(thread.locator('.done')).toHaveText('已解决')
  await expect(page.getByRole('tab', { name: '当前文件 0' })).toBeVisible()
  await expect(page.locator('.resolved')).toHaveCount(0)
  await thread.getByRole('button', { name: '回复', exact: true }).click()
  await thread.getByRole('textbox').fill('还是不对')
  await thread.getByRole('textbox').press('Enter')
  await expect(page.getByRole('tab', { name: '当前文件 1' })).toBeVisible()
  const id = sample.ref.split('/v')[0]
  expect(sample.cli('annotate', id).annotations[0].replies.at(-1)).toMatchObject({
    action: 'reopen',
    text: '还是不对',
    author: 'web',
  })

  writeFileSync(join(sample.dir, 'extra.md'), '# 第二版')
  const two = sample.cli('deliver', sample.dir, '-m', '提亮余票')
  await page.goto(two.url)
  await expect(page.locator('.edition .message')).toHaveText('提亮余票')
  const panel = page.getByRole('button', { name: '标注 · 1 条未解决', exact: true })
  await expect(panel).toHaveText('1 条未解决')
  await panel.click()
  await page.getByRole('button', { name: '查看全部文件的 1 条' }).click()
  await page.getByText('余票太暗').click()
  await expect(page).toHaveURL(/\/note@1\?.*base=1.*compare=2/)

  // Without a selection, a remark is about the file on screen or the whole version.
  const remark = page.getByLabel('直接写一条')
  await remark.fill('颜色可以了')
  await page.getByRole('button', { name: '收起标注' }).click()
  await panel.click()
  await expect(remark).toHaveValue('颜色可以了')
  await page.getByRole('button', { name: /^提交/ }).click()
  await expect(page.locator('.thread', { hasText: '颜色可以了' })).toBeInViewport()
  await expect(remark).toHaveValue('')
  await page.getByRole('tab', { name: /^全部文件/ }).click()
  await expect(remark).toHaveAccessibleDescription('关于 整个版本 #2')
  await remark.fill('整版都可以')
  await page.getByRole('button', { name: /^提交/ }).click()
  await expect(page.locator('.thread', { hasText: '整版都可以' })).toBeInViewport()
  const said = sample.cli('annotate', two.ref).annotations
  expect(said.map((n) => [n.text, n.target, n.positions])).toEqual([
    ['颜色可以了', 'review.md', []],
    ['整版都可以', undefined, []],
  ])
  await page.goto(new URL('/', two.url).href)
  await expect(page.locator('.recent-item')).toContainText('提亮余票')
  await expect(page.locator('.recent-item')).toContainText('3 条未解决')
})

test('a second click aimed at the page cannot confirm its result', async ({ page, sample }) => {
  writeFileSync(
    join(sample.dir, 'index.html'),
    `<!doctype html><body style="margin:0;height:100vh" onclick="artiflux.submit('review', { decision: 'approved' })">`,
  )
  const { ref, url } = sample.cli('deliver', sample.dir)
  await page.goto(url)
  const body = page.frameLocator('iframe[title=Artifact]').locator('body')
  await body.click()
  const confirm = page.getByRole('button', { name: '确认提交', exact: true })
  const box = (await confirm.boundingBox())!
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await expect(confirm).toHaveCount(0)
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2, { delay: 60 })
  await expect(confirm).toBeEnabled()
  expect(sample.cli('annotate', ref).results).toEqual([])
})

test('data and code reach the agent with the values and lines of the delivered file', async ({ page, sample }) => {
  const files = {
    'crlf.csv': 'Name,Note\r\nA,"one\r\ntwo\r\nthree"\r\nB,last\r\n',
    'ids.json': '{"id": 12345678901234567890, "price": 1.10}',
    'code.md': `---\ntitle: 说明\n---\n\n\`\`\`js\n${Array.from({ length: 9 }, (_, i) => `line${i}`).join('\n')}\n\`\`\`\n\n公式 $E=mc^2$ 中间的字\n`,
  }
  for (const [name, text] of Object.entries(files)) writeFileSync(join(sample.dir, name), text)
  const { ref, url } = sample.cli('deliver', sample.dir)
  async function mark(file: string, pick: () => Promise<void>) {
    await page.goto(`${url}?file=${file}`)
    await page.locator('.capsule').click()
    await pick()
    await page.getByLabel('标注意见').fill(file)
    await submitNote(page)
    await expect(page.getByRole('status').filter({ hasText: '已提交' })).toBeVisible()
    return sample.cli('annotate', ref).annotations.at(-1)!.positions[0]
  }
  expect(await mark('crlf.csv', () => page.getByRole('cell', { name: 'last' }).click())).toMatchObject({
    line: 5,
    end_line: 5,
    quote: 'last',
  })
  expect(await mark('ids.json', () => page.getByText('12345678901234567890').click())).toMatchObject({
    pointer: '/id',
    quote: '12345678901234567890',
  })
  await expect(page.locator('.json')).toContainText('1.10')
  const drag = (from: string, to: string) => async () => {
    const at = (text: string) =>
      page.locator('.prose').evaluate((root, text) => {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
        while (walker.nextNode()) {
          const start = walker.currentNode.nodeValue!.indexOf(text)
          if (start < 0) continue
          const range = new Range()
          range.setStart(walker.currentNode, start)
          range.setEnd(walker.currentNode, start + text.length)
          const { left, right, top, height } = range.getBoundingClientRect()
          return { left, right, y: top + height / 2 }
        }
        throw Error(text)
      }, text)
    const [a, b] = [await at(from), await at(to)]
    await page.mouse.move(a.left + 1, a.y)
    await page.mouse.down()
    await page.mouse.move(b.right - 1, b.y, { steps: 5 })
    await page.mouse.up()
  }
  await page.goto(`${url}?file=code.md`)
  await expect(page.locator('.prose pre').first()).toContainText('title: 说明')
  expect(await mark('code.md', drag('line3', 'line4'))).toMatchObject({
    line: 9,
    end_line: 10,
    quote: 'line3\nline4',
  })
  const words = await mark('code.md', drag('中间', '中间'))
  expect(words).toMatchObject({ quote: '中间', line: 17 })
  await page.goto(`${new URL('.', url).href}note@${sample.cli('annotate', ref).annotations.at(-1)!.id}`)
  await expect
    .poll(() => page.evaluate(() => [...(CSS.highlights.get('review') ?? [])].map(String).join()))
    .toBe('中间')
})

test('a region of an SVG without an intrinsic size captures the pixels under the box', async ({
  page,
  sample,
}) => {
  writeFileSync(
    join(sample.dir, 'dot.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200"><rect x="200" width="200" height="200" fill="#f00"/></svg>',
  )
  const { url } = sample.cli('deliver', sample.dir)
  await page.goto(`${url}?file=dot.svg`)
  await page.locator('.capsule').click()
  const box = (await page.locator('.image-bounds').boundingBox())!
  await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.1)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.95, box.y + box.height * 0.9, { steps: 4 })
  await page.mouse.up()
  const image = page.locator('.composer img')
  await expect(image).toBeVisible()
  const red = await image.evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const context = canvas.getContext('2d')!
    context.drawImage(img, 0, 0)
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
    let count = 0
    for (let i = 0; i < data.length; i += 4) if (data[i] > 200 && data[i + 1] < 50 && data[i + 3] > 200) count++
    return count / (data.length / 4)
  })
  expect(red).toBeGreaterThan(0.98)
})
test('a bubble beside a file previews its open notes and leads to them', async ({ page, sample }) => {
  sample.cli('annotate', sample.ref, 'review.md:5', '-m', '余票太暗')
  sample.cli('annotate', sample.ref, 'style.css:3', '-m', '换个颜色')
  await page.goto(sample.url)
  const bubble = page.getByRole('button', { name: '查看 review.md 的 1 条未解决标注' })
  await bubble.hover()
  await expect(page.getByRole('tooltip')).toHaveText('余票太暗')
  await bubble.click()
  await expect(page.getByRole('button', { name: '打开 review.md' })).toHaveAttribute('aria-current', 'true')
  await expect(page.getByRole('tab', { name: '当前文件 1' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.thread')).toHaveCount(1)
  await expect(page.locator('.thread')).toContainText('余票太暗')

  // The bubble keeps up with what the agent writes, and leads back from the other files.
  await page.getByRole('tab', { name: '全部文件 2' }).click()
  await expect(page.locator('.thread')).toHaveCount(2)
  sample.cli('annotate', sample.ref, 'review.md:7', '-m', '再看一处')
  await page.getByRole('button', { name: '查看 review.md 的 2 条未解决标注' }).click({ timeout: 9000 })
  await expect(page.getByRole('tab', { name: '当前文件 2' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.thread', { hasText: '再看一处' })).toBeVisible()
})

test('a folding group keeps its stuck title in place, and a bubble unfolds it again', async ({ page, sample }) => {
  mkdirSync(join(sample.dir, 'data'))
  writeFileSync(join(sample.dir, 'data/week.json'), '{}')
  const { ref, url } = sample.cli('deliver', sample.dir, '-m', '加入数据')
  for (const line of [1, 3, 5, 7]) sample.cli('annotate', ref, `review.md:${line}`, '-m', `第 ${line} 行`)
  sample.cli('annotate', ref, 'data/week.json', '-m', '数据')
  // Enough below the group to scroll once it is folded.
  for (const n of [1, 2, 3, 4]) sample.cli('annotate', ref, 'style.css:3', '-m', `颜色 ${n}`)
  await page.setViewportSize({ width: 1280, height: 520 })
  await page.goto(url)
  await page.getByRole('button', { name: /^标注( ·|$)/ }).click()
  await page.getByRole('tab', { name: '全部文件 9' }).click()
  const title = page.locator('.note-group > summary', { hasText: 'review.md' })
  const last = page.locator('.thread', { hasText: '第 7 行' })
  await last.scrollIntoViewIfNeeded()
  const top = (await title.boundingBox())!.y
  await title.click()
  await expect(last).toBeHidden()
  expect(Math.abs((await title.boundingBox())!.y - top)).toBeLessThan(1)

  const folder = page.locator('.note-group', { hasText: 'data/week.json' })
  await folder.locator('summary').click()
  await expect(folder.locator('.thread')).toBeHidden()
  await page.getByRole('button', { name: /^查看 data.* 的 1 条未解决标注/ }).click()
  await expect(folder.locator('.thread')).toBeInViewport()
})
