/**
 * Detect and parse oversized Wiki tables so the reader can virtualize
 * rows instead of running marked + DOMPurify + v-html on the whole page.
 *
 * Important: do not detect only by a leading `<table`. The relations page
 * starts with a `<p>` intro, then one huge HTML table (often almost no
 * newlines). Zone pages are one large GFM pipe table after a short intro.
 */
import { marked } from 'marked'
import { sanitizeMarkdownHTML } from './security.ts'

/** Field zone is ~72 rows and must stay on the existing v-html path. */
export const LARGE_TABLE_ROW_THRESHOLD = 100

export type WikiLargeTableKind = 'html' | 'gfm'

export interface WikiLargeTableDetection {
  kind: WikiLargeTableKind
  rowCount: number
}

export interface WikiLargeTableParse {
  kind: WikiLargeTableKind
  intro: string
  leftover: string
  introIsHtml: boolean
  leftoverIsHtml: boolean
  headers: string[]
  headerIsHtml: boolean
  cellsAreHtml: boolean
  rows: string[][]
}

export function shouldUseLargeTableReader(
  content: string,
  threshold = LARGE_TABLE_ROW_THRESHOLD,
): boolean {
  return detectLargeWikiTable(content, threshold) !== null
}

/**
 * Prefer an HTML table when it already clears the threshold; otherwise look
 * for a dominant GFM table. Counting `<tr` is used because the document may
 * start with an intro paragraph, not `<table`.
 */
export function detectLargeWikiTable(
  content: string,
  threshold = LARGE_TABLE_ROW_THRESHOLD,
): WikiLargeTableDetection | null {
  if (!content) return null
  const htmlRows = countHtmlTableRows(content)
  if (htmlRows >= threshold) return { kind: 'html', rowCount: htmlRows }
  const gfmRows = countLargestGfmTableRows(content)
  if (gfmRows >= threshold) return { kind: 'gfm', rowCount: gfmRows }
  return null
}

export function countHtmlTableRows(content: string): number {
  if (!content) return 0
  let count = 0
  const re = /<tr\b/gi
  while (re.exec(content) !== null) count++
  return count
}

const GFM_ROW = /^\s*\|.*\|\s*$/
const GFM_SEPARATOR = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/

export function countLargestGfmTableRows(content: string): number {
  if (!content) return 0
  let max = 0
  let current = 0
  // Split is cheap here: HTML heavy pages have almost no newlines, GFM
  // zone pages are a few thousand lines.
  const lines = content.split('\n')
  for (const line of lines) {
    if (GFM_SEPARATOR.test(line)) {
      if (current === 0) current = 1
      continue
    }
    if (GFM_ROW.test(line)) {
      current++
      if (current > max) max = current
      continue
    }
    current = 0
  }
  return max
}

export function yieldToIdle(timeout = 50): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(() => resolve(), { timeout })
      return
    }
    setTimeout(resolve, 0)
  })
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    const err = new Error('aborted')
    err.name = 'AbortError'
    throw err
  }
}

function findTag(content: string, pattern: RegExp, from = 0): number {
  const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g')
  re.lastIndex = from
  const match = re.exec(content)
  return match ? match.index : -1
}

function extractCellsFromRow(rowHtml: string): string[] | null {
  const cells: string[] = []
  const re = /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi
  let match: RegExpExecArray | null
  while ((match = re.exec(rowHtml)) !== null) cells.push(match[1])
  return cells.length > 0 ? cells : null
}

function parseHtmlHeader(tableHtml: string): { headers: string[]; bodyStart: number } {
  const theadStart = findTag(tableHtml, /<thead\b/i)
  if (theadStart >= 0) {
    const theadEnd = findTag(tableHtml, /<\/thead>/i, theadStart)
    if (theadEnd >= 0) {
      const thead = tableHtml.slice(theadStart, theadEnd)
      const headers = extractCellsFromRow(thead) || []
      const after = theadEnd + '</thead>'.length
      const tbody = findTag(tableHtml, /<tbody\b/i, after)
      const bodyStart = tbody >= 0 ? findTag(tableHtml, />/i, tbody) + 1 : after
      return { headers, bodyStart }
    }
  }
  const firstClose = findTag(tableHtml, /<\/tr>/i)
  if (firstClose < 0) return { headers: [], bodyStart: 0 }
  const firstRow = tableHtml.slice(0, firstClose)
  const headers = extractCellsFromRow(firstRow) || []
  return { headers, bodyStart: firstClose + '</tr>'.length }
}

function collectHtmlRows(segment: string, from: number, until: number, limit: number): {
  rows: string[][]
  next: number
  done: boolean
} {
  const rows: string[][] = []
  let pos = from
  const closeRe = /<\/tr>/gi
  closeRe.lastIndex = pos
  while (rows.length < limit) {
    const match = closeRe.exec(segment)
    if (!match || match.index >= until) {
      return { rows, next: until, done: true }
    }
    const rowHtml = segment.slice(pos, match.index)
    const cells = extractCellsFromRow(rowHtml)
    if (cells) rows.push(cells)
    pos = match.index + match[0].length
    closeRe.lastIndex = pos
  }
  return { rows, next: pos, done: pos >= until }
}

export async function parseLargeWikiTable(
  content: string,
  kind: WikiLargeTableKind,
  options: {
    signal?: AbortSignal
    onProgress?: (parsed: number, totalHint: number) => void
    chunkSize?: number
  } = {},
): Promise<WikiLargeTableParse> {
  const chunkSize = options.chunkSize ?? 250
  throwIfAborted(options.signal)
  if (kind === 'gfm') {
    await yieldToIdle()
    throwIfAborted(options.signal)
    const parsed = parseGfmTable(content)
    options.onProgress?.(parsed.rows.length, parsed.rows.length)
    return parsed
  }
  return parseHtmlTable(content, { ...options, chunkSize })
}

async function parseHtmlTable(
  content: string,
  options: {
    signal?: AbortSignal
    onProgress?: (parsed: number, totalHint: number) => void
    chunkSize: number
  },
): Promise<WikiLargeTableParse> {
  await yieldToIdle()
  throwIfAborted(options.signal)
  const tableStart = findTag(content, /<table\b/i)
  if (tableStart < 0) {
    return emptyParse('html', content, true)
  }
  const tableTagEnd = findTag(content, />/i, tableStart)
  const innerStart = tableTagEnd >= 0 ? tableTagEnd + 1 : tableStart
  const tableEnd = findTag(content, /<\/table>/i, innerStart)
  const innerEnd = tableEnd >= 0 ? tableEnd : content.length
  const intro = content.slice(0, tableStart).trim()
  const leftover = tableEnd >= 0 ? content.slice(tableEnd + '</table>'.length).trim() : ''
  const tableHtml = content.slice(innerStart, innerEnd)
  const { headers, bodyStart } = parseHtmlHeader(tableHtml)
  const totalHint = Math.max(0, countHtmlTableRows(content) - (headers.length > 0 ? 1 : 0))
  const rows: string[][] = []
  let pos = bodyStart
  let done = false
  while (!done) {
    throwIfAborted(options.signal)
    const chunk = collectHtmlRows(tableHtml, pos, tableHtml.length, options.chunkSize)
    rows.push(...chunk.rows)
    pos = chunk.next
    done = chunk.done
    options.onProgress?.(rows.length, totalHint || rows.length)
    if (!done) await yieldToIdle()
  }
  return {
    kind: 'html',
    intro,
    leftover,
    introIsHtml: true,
    leftoverIsHtml: true,
    headers,
    headerIsHtml: true,
    cellsAreHtml: true,
    rows,
  }
}

function emptyParse(kind: WikiLargeTableKind, intro: string, isHtml: boolean): WikiLargeTableParse {
  return {
    kind,
    intro,
    leftover: '',
    introIsHtml: isHtml,
    leftoverIsHtml: isHtml,
    headers: [],
    headerIsHtml: isHtml,
    cellsAreHtml: isHtml,
    rows: [],
  }
}

function splitGfmRow(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|')) s = s.slice(0, -1)
  return s.split('|').map((cell) => cell.trim())
}

function parseGfmTable(content: string): WikiLargeTableParse {
  const lines = content.split('\n')
  let bestStart = -1
  let bestEnd = -1
  let bestCount = 0
  let i = 0
  while (i < lines.length) {
    if (!GFM_ROW.test(lines[i]) && !GFM_SEPARATOR.test(lines[i])) {
      i++
      continue
    }
    const start = i
    let count = 0
    while (i < lines.length && (GFM_ROW.test(lines[i]) || GFM_SEPARATOR.test(lines[i]))) {
      if (!GFM_SEPARATOR.test(lines[i])) count++
      i++
    }
    if (count > bestCount) {
      bestCount = count
      bestStart = start
      bestEnd = i
    }
  }
  if (bestStart < 0) return emptyParse('gfm', content.trim(), false)
  const intro = lines.slice(0, bestStart).join('\n').trim()
  const leftover = lines.slice(bestEnd).join('\n').trim()
  const block = lines.slice(bestStart, bestEnd)
  let headerIndex = 0
  if (block.length > 1 && GFM_SEPARATOR.test(block[1])) headerIndex = 0
  const headers = splitGfmRow(block[headerIndex] || '')
  const rows: string[][] = []
  for (let j = headerIndex + 1; j < block.length; j++) {
    if (GFM_SEPARATOR.test(block[j])) continue
    const cells = splitGfmRow(block[j])
    if (headers.length > 0 && cells.length < headers.length) {
      while (cells.length < headers.length) cells.push('')
    }
    rows.push(cells)
  }
  return {
    kind: 'gfm',
    intro,
    leftover,
    introIsHtml: false,
    leftoverIsHtml: false,
    headers,
    headerIsHtml: false,
    cellsAreHtml: false,
    rows,
  }
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function stripCellText(raw: string): string {
  if (!raw) return ''
  return raw
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
}

export function replaceWikiLinks(source: string, resolveSlugTitle?: (slug: string) => string): string {
  return source.replace(/\[\[([^\]]+)\]\]/g, (_, inner: string) => {
    const pipeIdx = inner.indexOf('|')
    const slug = (pipeIdx > 0 ? inner.slice(0, pipeIdx) : inner).trim()
    const display = pipeIdx > 0
      ? inner.slice(pipeIdx + 1).trim()
      : (resolveSlugTitle ? resolveSlugTitle(slug) : slug)
    return `<a href="#" class="wiki-content-link" data-slug="${escapeHtml(slug)}">${escapeHtml(display)}</a>`
  })
}

function unwrapSingleParagraph(html: string): string {
  const trimmed = html.trim()
  const match = trimmed.match(/^<p>([\s\S]*)<\/p>$/i)
  if (!match) return trimmed
  if (/<p\b/i.test(match[1])) return trimmed
  return match[1]
}

export function renderWikiSnippet(
  raw: string,
  options: {
    alreadyHtml?: boolean
    resolveSlugTitle?: (slug: string) => string
  } = {},
): string {
  if (!raw) return ''
  if (options.alreadyHtml) {
    const withLinks = replaceWikiLinks(raw, options.resolveSlugTitle)
    return sanitizeMarkdownHTML(withLinks)
  }
  const withLinks = replaceWikiLinks(raw, options.resolveSlugTitle)
  const html = marked.parse(withLinks, { breaks: true, async: false }) as string
  return unwrapSingleParagraph(sanitizeMarkdownHTML(html))
}

export function tableToTsv(headers: string[], rows: string[][]): string {
  const escapeCell = (value: string) => {
    const text = stripCellText(value)
    if (/[\t\n\r]/.test(text)) return text.replace(/\t/g, ' ').replace(/\r?\n/g, ' ')
    return text
  }
  const lines = [headers.map(escapeCell).join('\t')]
  for (const row of rows) lines.push(row.map(escapeCell).join('\t'))
  return lines.join('\n')
}

export function findMatchingRowIndexes(rows: string[][], query: string): number[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const hits: number[] = []
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    for (let j = 0; j < row.length; j++) {
      if (stripCellText(row[j]).toLowerCase().includes(q)) {
        hits.push(i)
        break
      }
    }
  }
  return hits
}

export function estimateColumnWidths(
  headers: string[],
  rows: string[][],
  options: { min?: number; max?: number; sample?: number } = {},
): number[] {
  const min = options.min ?? 80
  const max = options.max ?? 360
  const sample = options.sample ?? 40
  const count = headers.length
  if (count === 0) return []
  const weights = new Array(count).fill(0)
  const measure = (raw: string) => {
    const text = stripCellText(raw)
    let w = 0
    for (const ch of text) w += ch.charCodeAt(0) > 255 ? 14 : 8
    return Math.min(max, Math.max(min, w + 24))
  }
  for (let c = 0; c < count; c++) weights[c] = measure(headers[c] || '')
  const picked: number[] = []
  const n = rows.length
  for (let i = 0; i < Math.min(sample, n); i++) picked.push(i)
  for (let i = Math.max(sample, n - 10); i < n; i++) picked.push(i)
  const step = Math.max(1, Math.floor(n / 30))
  for (let i = sample; i < n - 10; i += step) picked.push(i)
  for (const i of picked) {
    const row = rows[i]
    if (!row) continue
    for (let c = 0; c < count; c++) {
      weights[c] = Math.max(weights[c], measure(row[c] || ''))
    }
  }
  return weights
}

export function cellMatchesQuery(raw: string, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return false
  return stripCellText(raw).toLowerCase().includes(q)
}
