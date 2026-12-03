<template>
  <div class="wiki-large-table" :class="{ 'wiki-large-table--compact': compact }">
    <div v-if="introHtml" class="wiki-reader-body wiki-large-table-intro" v-html="introHtml" @click="onContentClick"></div>

    <div class="wiki-large-table-toolbar">
      <span class="wiki-large-table-status">{{ statusText }}</span>
      <div class="wiki-large-table-search">
        <t-input
          v-model="searchQuery"
          size="small"
          clearable
          :disabled="!parsedRows.length"
          :placeholder="searchPlaceholder"
          @enter="runSearch"
          @clear="clearSearch"
        >
          <template #prefixIcon><t-icon name="search" /></template>
        </t-input>
        <template v-if="searchQuery.trim()">
          <span class="wiki-large-table-search-count">{{ searchCountText }}</span>
          <t-button size="small" variant="outline" :disabled="!matches.length" @click="gotoMatch(-1)">上一处</t-button>
          <t-button size="small" variant="outline" :disabled="!matches.length" @click="gotoMatch(1)">下一处</t-button>
        </template>
      </div>
      <t-button size="small" variant="outline" :disabled="!parsedRows.length" :loading="copying" @click="copyTable">
        {{ copyLabel }}
      </t-button>
    </div>

    <div v-if="errorMessage" class="wiki-large-table-error">{{ errorMessage }}</div>

    <div v-else-if="loading && !headers.length" class="wiki-large-table-loading">
      <t-loading size="small" />
      <span>{{ statusText }}</span>
    </div>

    <div v-else class="wiki-large-table-frame">
      <div ref="hScrollRef" class="wiki-large-table-hscroll">
        <div class="wiki-large-table-inner" :style="{ minWidth: tableMinWidth + 'px' }">
          <div class="wiki-large-table-header" :style="gridStyle" @click="onContentClick">
            <div
              v-for="(header, index) in renderedHeaders"
              :key="'h-' + index"
              class="wiki-large-table-cell wiki-large-table-cell--header"
              v-html="header"
            ></div>
          </div>
          <DynamicScroller
            v-if="scrollerItems.length"
            ref="scrollerRef"
            class="wiki-large-table-scroller"
            :items="scrollerItems"
            :min-item-size="36"
            key-field="id"
            :buffer="400"
          >
            <template #default="{ item, index, active }">
              <DynamicScrollerItem
                :item="item"
                :active="active"
                :data-index="index"
                :size-dependencies="[item.cells, activeQuery, currentMatchIndex]"
              >
                <div
                  class="wiki-large-table-row"
                  :class="{ 'is-current-match': isCurrentMatch(item.id) }"
                  :style="gridStyle"
                  @click="onContentClick"
                >
                  <div
                    v-for="(cell, cellIndex) in renderedRow(item)"
                    :key="item.id + '-' + cellIndex"
                    class="wiki-large-table-cell"
                    :class="{ 'is-match': cell.match }"
                    v-html="cell.html"
                  ></div>
                </div>
              </DynamicScrollerItem>
            </template>
          </DynamicScroller>
          <div v-else-if="!loading" class="wiki-large-table-empty">没有可显示的表格行</div>
        </div>
      </div>
    </div>

    <div v-if="leftoverHtml" class="wiki-reader-body wiki-large-table-leftover" v-html="leftoverHtml" @click="onContentClick"></div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { DynamicScroller, DynamicScrollerItem } from 'vue-virtual-scroller'
import type { ProtectedFileAccessContext } from '@/utils/protectedFileAccess'
import { hydrateProtectedFileImages } from '@/utils/security'
import {
  detectLargeWikiTable,
  estimateColumnWidths,
  findMatchingRowIndexes,
  parseLargeWikiTable,
  renderWikiSnippet,
  tableToTsv,
  cellMatchesQuery,
  type WikiLargeTableKind,
  type WikiLargeTableParse,
} from '@/utils/wikiLargeTable'

const props = withDefaults(defineProps<{
  content: string
  compact?: boolean
  fileAccess?: ProtectedFileAccessContext
  resolveSlugTitle?: (slug: string) => string
}>(), {
  compact: false,
})

const emit = defineEmits<{
  'content-click': [event: MouseEvent]
}>()

const loading = ref(true)
const parsedRows = ref<string[][]>([])
const headers = ref<string[]>([])
const headerIsHtml = ref(false)
const cellsAreHtml = ref(false)
const introHtml = ref('')
const leftoverHtml = ref('')
const errorMessage = ref('')
const progressParsed = ref(0)
const progressHint = ref(0)
const detectedKind = ref<WikiLargeTableKind | null>(null)
const detectedCount = ref(0)
const colWidths = ref<number[]>([])
const searchQuery = ref('')
const matches = ref<number[]>([])
const currentMatchIndex = ref(-1)
const activeQuery = ref('')
const copying = ref(false)
const copyLabel = ref('复制整表')
const hScrollRef = ref<HTMLElement | null>(null)
const scrollerRef = ref<{ scrollToItem?: (index: number) => void } | null>(null)

const renderedCache = new Map<string, string>()
let parseSeq = 0
let abortParse: AbortController | null = null
let copyResetTimer: ReturnType<typeof setTimeout> | null = null

const searchPlaceholder = '在本表中查找'
const scrollerItems = computed(() => parsedRows.value.map((cells, id) => ({ id, cells })))

const tableMinWidth = computed(() => {
  const widths = colWidths.value
  if (!widths.length) return 640
  return widths.reduce((sum, w) => sum + w, 0)
})

const gridStyle = computed(() => ({
  gridTemplateColumns: colWidths.value.map((w) => `${w}px`).join(' ') || '1fr',
}))

const statusText = computed(() => {
  if (errorMessage.value) return '表格解析失败'
  if (loading.value && !parsedRows.value.length) {
    const hint = progressHint.value || detectedCount.value
    if (progressParsed.value > 0 && hint > 0) return `加载中… 已解析 ${progressParsed.value} / 约 ${hint} 行`
    if (hint > 0) return `加载中… 共约 ${hint} 行`
    return '加载中…'
  }
  if (loading.value) return `加载中… 已解析 ${parsedRows.value.length} 行`
  return `共 ${parsedRows.value.length} 行`
})

const searchCountText = computed(() => {
  if (!activeQuery.value) return ''
  if (!matches.value.length) return '无匹配'
  return `${currentMatchIndex.value + 1} / ${matches.value.length}`
})

const renderedHeaders = computed(() =>
  headers.value.map((header) => renderCached(`h:${header}`, header, headerIsHtml.value)),
)

function renderCached(key: string, raw: string, alreadyHtml: boolean): string {
  const hit = renderedCache.get(key)
  if (hit !== undefined) return hit
  const html = renderWikiSnippet(raw, {
    alreadyHtml,
    resolveSlugTitle: props.resolveSlugTitle,
  })
  renderedCache.set(key, html)
  return html
}

function renderedRow(item: { id: number; cells: string[] }): Array<{ html: string; match: boolean }> {
  const q = activeQuery.value
  return item.cells.map((cell, cellIndex) => ({
    html: renderCached(`${item.id}:${cellIndex}:${cell}`, cell, cellsAreHtml.value),
    match: q ? cellMatchesQuery(cell, q) : false,
  }))
}

function isCurrentMatch(id: number): boolean {
  return currentMatchIndex.value >= 0 && matches.value[currentMatchIndex.value] === id
}

function onContentClick(event: MouseEvent) {
  emit('content-click', event)
}

async function startParse(content: string) {
  abortParse?.abort()
  const seq = ++parseSeq
  const controller = new AbortController()
  abortParse = controller
  loading.value = true
  errorMessage.value = ''
  parsedRows.value = []
  headers.value = []
  introHtml.value = ''
  leftoverHtml.value = ''
  progressParsed.value = 0
  progressHint.value = 0
  renderedCache.clear()
  clearSearch()

  const detection = detectLargeWikiTable(content)
  detectedKind.value = detection?.kind ?? null
  detectedCount.value = detection?.rowCount ?? 0
  await nextTick()

  if (!detection) {
    if (seq !== parseSeq) return
    loading.value = false
    errorMessage.value = '没有检测到可虚拟化的大表'
    return
  }

  try {
    const parsed: WikiLargeTableParse = await parseLargeWikiTable(content, detection.kind, {
      signal: controller.signal,
      onProgress: (parsedCount, totalHint) => {
        if (seq !== parseSeq) return
        progressParsed.value = parsedCount
        progressHint.value = totalHint
      },
    })
    if (seq !== parseSeq) return
    applyParse(parsed)
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') return
    console.error('Failed to parse large wiki table:', error)
    if (seq !== parseSeq) return
    errorMessage.value = '表格解析失败，请刷新后重试'
  } finally {
    if (seq === parseSeq) loading.value = false
  }
}

function applyParse(parsed: WikiLargeTableParse) {
  headers.value = parsed.headers
  headerIsHtml.value = parsed.headerIsHtml
  cellsAreHtml.value = parsed.cellsAreHtml
  parsedRows.value = parsed.rows
  colWidths.value = estimateColumnWidths(parsed.headers, parsed.rows)
  introHtml.value = parsed.intro
    ? renderWikiSnippet(parsed.intro, {
      alreadyHtml: parsed.introIsHtml,
      resolveSlugTitle: props.resolveSlugTitle,
    })
    : ''
  leftoverHtml.value = parsed.leftover
    ? renderWikiSnippet(parsed.leftover, {
      alreadyHtml: parsed.leftoverIsHtml,
      resolveSlugTitle: props.resolveSlugTitle,
    })
    : ''
  void hydrateVisible()
}

async function hydrateVisible() {
  await nextTick()
  const root = hScrollRef.value
  if (root && props.fileAccess) {
    await hydrateProtectedFileImages(root, props.fileAccess)
  }
}

function runSearch() {
  activeQuery.value = searchQuery.value.trim()
  matches.value = findMatchingRowIndexes(parsedRows.value, activeQuery.value)
  currentMatchIndex.value = matches.value.length ? 0 : -1
  if (currentMatchIndex.value >= 0) scrollToMatch()
}

function clearSearch() {
  searchQuery.value = ''
  activeQuery.value = ''
  matches.value = []
  currentMatchIndex.value = -1
}

function gotoMatch(step: number) {
  if (!matches.value.length) return
  const total = matches.value.length
  currentMatchIndex.value = (currentMatchIndex.value + step + total) % total
  scrollToMatch()
}

function scrollToMatch() {
  const rowIndex = matches.value[currentMatchIndex.value]
  if (rowIndex === undefined) return
  scrollerRef.value?.scrollToItem?.(rowIndex)
}

async function copyTable() {
  if (!parsedRows.value.length) return
  copying.value = true
  try {
    const tsv = tableToTsv(headers.value, parsedRows.value)
    await navigator.clipboard.writeText(tsv)
    copyLabel.value = '已复制'
    if (copyResetTimer) clearTimeout(copyResetTimer)
    copyResetTimer = setTimeout(() => {
      copyLabel.value = '复制整表'
    }, 2000)
  } catch (error) {
    console.error('Failed to copy wiki table:', error)
    copyLabel.value = '复制失败'
    if (copyResetTimer) clearTimeout(copyResetTimer)
    copyResetTimer = setTimeout(() => {
      copyLabel.value = '复制整表'
    }, 2000)
  } finally {
    copying.value = false
  }
}

watch(
  () => props.content,
  (content) => {
    void startParse(content || '')
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  abortParse?.abort()
  if (copyResetTimer) clearTimeout(copyResetTimer)
})
</script>

<style scoped>
.wiki-large-table {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.wiki-large-table--compact {
  min-height: 240px;
  height: 55vh;
}

.wiki-large-table-intro,
.wiki-large-table-leftover {
  flex: 0 0 auto;
}

.wiki-large-table-toolbar {
  flex: 0 0 auto;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.wiki-large-table-status {
  color: var(--td-text-color-secondary);
  font-size: var(--app-text-md, 13px);
}

.wiki-large-table-search {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

.wiki-large-table-search :deep(.t-input) {
  width: 220px;
}

.wiki-large-table-search-count {
  color: var(--td-text-color-secondary);
  font-size: var(--app-text-md, 13px);
  min-width: 4em;
}

.wiki-large-table-loading,
.wiki-large-table-empty,
.wiki-large-table-error {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--td-text-color-secondary);
  padding: 16px 0;
}

.wiki-large-table-error {
  color: var(--td-error-color);
}

.wiki-large-table-frame {
  flex: 1;
  min-height: 160px;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--td-component-stroke);
  border-radius: var(--app-radius-sm, 6px);
  background: var(--td-bg-color-container);
  overflow: hidden;
}

.wiki-large-table-hscroll {
  flex: 1;
  min-height: 0;
  overflow-x: auto;
  overflow-y: hidden;
  display: flex;
  flex-direction: column;
}

.wiki-large-table-inner {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.wiki-large-table-header,
.wiki-large-table-row {
  display: grid;
  width: 100%;
}

.wiki-large-table-header {
  position: sticky;
  top: 0;
  z-index: 2;
  background: var(--td-bg-color-secondarycontainer);
  flex: 0 0 auto;
  border-bottom: 1px solid var(--td-component-stroke);
}

.wiki-large-table-scroller {
  flex: 1;
  height: 100%;
  min-height: 0;
}

.wiki-large-table-cell {
  padding: 8px 12px;
  border-right: 1px solid var(--td-component-stroke);
  border-bottom: 1px solid var(--td-component-stroke);
  text-align: left;
  vertical-align: top;
  word-break: break-word;
  font-size: var(--app-text-md, 13px);
  line-height: 1.55;
}

.wiki-large-table-cell:last-child {
  border-right: none;
}

.wiki-large-table-cell--header {
  font-weight: 600;
  color: var(--td-text-color-primary);
  white-space: nowrap;
}

.wiki-large-table-row:hover .wiki-large-table-cell {
  background: var(--td-bg-color-secondarycontainer);
}

.wiki-large-table-cell.is-match {
  background: color-mix(in srgb, var(--td-warning-color) 18%, transparent);
}

.wiki-large-table-row.is-current-match .wiki-large-table-cell {
  background: color-mix(in srgb, var(--td-brand-color) 14%, transparent);
}

.wiki-large-table-cell :deep(a.wiki-content-link) {
  color: var(--td-brand-color);
  text-decoration: none;
  border-bottom: 1px dashed var(--td-brand-color);
  cursor: pointer;
  font-weight: 500;
}

.wiki-large-table-cell :deep(a.wiki-content-link:hover) {
  border-bottom-style: solid;
  text-decoration: none !important;
}

.wiki-large-table-cell :deep(p) {
  margin: 0;
}
</style>
