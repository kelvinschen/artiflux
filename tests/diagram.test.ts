import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderMermaidSVGAsync } from 'beautiful-mermaid'

// The published parser reads ASCII names only and takes the dashes of an arrow into a name.
test('flowcharts keep names in any language, and arrows need no spaces', async () => {
  const svg = await renderMermaidSVGAsync(
    [
      'graph LR',
      'subgraph 开发者的电脑',
      '用户-->|写入|数据库[(本机数据)]',
      'end',
      'subgraph team [团队服务器]',
      'us-east-->B',
      'end',
      '数据库-->us-east',
    ].join('\n'),
  )
  const ids = (kind: string) =>
    [...svg.matchAll(new RegExp(`class="${kind}" data-id="([^"]+)" data-label="([^"]+)"`, 'g'))].map((m) => [
      m[1],
      m[2],
    ])
  assert.deepEqual(ids('subgraph'), [
    ['开发者的电脑', '开发者的电脑'],
    ['team', '团队服务器'],
  ])
  assert.deepEqual(ids('node'), [
    ['用户', '用户'],
    ['数据库', '本机数据'],
    ['us-east', 'us-east'],
    ['B', 'B'],
  ])
  assert.equal(svg.match(/<polyline[^>]*class="edge"/g)?.length, 3)
})
