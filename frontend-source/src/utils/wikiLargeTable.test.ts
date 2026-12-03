import assert from 'node:assert/strict'
import test from 'node:test'

import {
  LARGE_TABLE_ROW_THRESHOLD,
  countHtmlTableRows,
  countLargestGfmTableRows,
  detectLargeWikiTable,
  estimateColumnWidths,
  findMatchingRowIndexes,
  parseLargeWikiTable,
  shouldUseLargeTableReader,
  stripCellText,
  tableToTsv,
} from './wikiLargeTable.ts'

function htmlTable(rows: number, intro = '<p>引言</p>', cols = ['A', 'B']): string {
  const head = `<thead><tr>${cols.map((c) => `<th>${c}</th>`).join('')}</tr></thead>`
  const body = Array.from({ length: rows }, (_, i) =>
    `<tr><td>r${i}-1</td><td>r${i}-2 [[slug-${i}|链接${i}]]</td></tr>`,
  ).join('')
  return `${intro}<table>${head}<tbody>${body}</tbody></table>`
}

function gfmTable(rows: number, intro = '草稿说明\n'): string {
  const header = '|名|种|条件|\n|---|---|---|\n'
  const body = Array.from({ length: rows }, (_, i) => `|卡${i}|怪兽|说明${i}|`).join('\n')
  return `${intro}\n${header}${body}\n`
}

test('threshold stays above a 72-row HTML field-zone-sized table', () => {
  const content = htmlTable(71, '<p>场地区</p>') // 71 data + 1 header = 72 tr
  assert.equal(countHtmlTableRows(content), 72)
  assert.equal(shouldUseLargeTableReader(content), false)
  assert.equal(detectLargeWikiTable(content), null)
})

test('HTML detection does not require the page to start with <table', () => {
  const content = htmlTable(120, '<p>新规范草稿：已确认</p>')
  assert.ok(!content.trim().startsWith('<table'))
  const detected = detectLargeWikiTable(content)
  assert.deepEqual(detected, { kind: 'html', rowCount: 121 })
  assert.equal(shouldUseLargeTableReader(content), true)
})

test('HTML rows are split by </tr> even when the table has almost no newlines', () => {
  const intro = '<p>引言几乎没有换行</p>'
  const content = htmlTable(130, intro).replace(/\n/g, '')
  assert.equal(content.split('\n').length, 1)
  return parseLargeWikiTable(content, 'html').then((parsed) => {
    assert.equal(parsed.kind, 'html')
    assert.equal(parsed.introIsHtml, true)
    assert.ok(parsed.intro.includes('引言几乎没有换行'))
    assert.equal(parsed.headers.length, 2)
    assert.equal(stripCellText(parsed.headers[0]), 'A')
    assert.equal(parsed.rows.length, 130)
    assert.equal(parsed.rows[0][0], 'r0-1')
    assert.ok(parsed.rows[129][1].includes('[[slug-129|链接129]]'))
  })
})

test('GFM zone-style tables are detected by pipe rows, not <tr>', () => {
  const content = gfmTable(150)
  assert.equal(countHtmlTableRows(content), 0)
  assert.ok(countLargestGfmTableRows(content) >= 151)
  const detected = detectLargeWikiTable(content)
  assert.equal(detected?.kind, 'gfm')
  assert.ok((detected?.rowCount ?? 0) >= LARGE_TABLE_ROW_THRESHOLD)
})

test('GFM parse keeps intro and does not require marked on the whole table', () => {
  const content = gfmTable(110, '草稿：原卡片链接待定位。')
  return parseLargeWikiTable(content, 'gfm').then((parsed) => {
    assert.equal(parsed.kind, 'gfm')
    assert.equal(parsed.cellsAreHtml, false)
    assert.ok(parsed.intro.includes('原卡片链接待定位'))
    assert.deepEqual(parsed.headers, ['名', '种', '条件'])
    assert.equal(parsed.rows.length, 110)
    assert.deepEqual(parsed.rows[0], ['卡0', '怪兽', '说明0'])
    assert.deepEqual(parsed.rows[109], ['卡109', '怪兽', '说明109'])
  })
})

test('a short GFM table stays on the old path', () => {
  const content = gfmTable(20)
  assert.equal(shouldUseLargeTableReader(content), false)
})

test('search and TSV copy use visible text, not raw tags', () => {
  const headers = ['起点', '说明']
  const rows = [
    ['A1', '普通说明'],
    ['B2', '含 [[abc|目标卡片]] 的格子'],
    ['C3', '<b>加粗</b>文字'],
  ]
  const hits = findMatchingRowIndexes(rows, '目标卡片')
  assert.deepEqual(hits, [1])
  const tsv = tableToTsv(headers, rows)
  assert.ok(tsv.startsWith('起点\t说明\n'))
  assert.ok(tsv.includes('目标卡片'))
  assert.ok(!tsv.includes('[[abc|'))
  assert.ok(!tsv.includes('<b>'))
})

test('column width estimates stay within caps and remain stable for long cells', () => {
  const headers = ['ID', '理由']
  const rows = Array.from({ length: 30 }, (_, i) => [
    `id-${i}`,
    '这段关联理由写得很长，需要更宽的一列来展示完整说明文字',
  ])
  const widths = estimateColumnWidths(headers, rows)
  assert.equal(widths.length, 2)
  assert.ok(widths[0] >= 80)
  assert.ok(widths[1] > widths[0])
  assert.ok(widths.every((w) => w >= 80 && w <= 360))
})
