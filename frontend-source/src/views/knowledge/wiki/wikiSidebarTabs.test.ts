import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { visibleWikiSidebarTabs, type WikiSidebarTabCandidate } from './wikiSidebarTabs.ts'

const shellOptions = {
  canEdit: true,
  shellTab: 'knowledge',
  settledTabs: ['knowledge', 'summary'],
}

function tab(type: string, total: number, settled = true): WikiSidebarTabCandidate {
  return { type, total, settled }
}

test('drops empty tabs and keeps non-empty tabs in their existing order', () => {
  const visible = visibleWikiSidebarTabs(
    [tab('knowledge', 4), tab('summary', 0), tab('other', 2)],
    shellOptions,
  )

  assert.deepEqual(visible.map(item => item.type), ['knowledge', 'other'])
})

test('keeps the knowledge shell when an editable wiki has finished loading empty', () => {
  const visible = visibleWikiSidebarTabs(
    [tab('knowledge', 0), tab('summary', 0)],
    shellOptions,
  )

  assert.deepEqual(visible.map(item => item.type), ['knowledge'])
  assert.equal(visible[0]?.total, 0)
})

test('hides the shell tab while any content tab is still loading', () => {
  const visible = visibleWikiSidebarTabs(
    [tab('knowledge', 0, true), tab('summary', 0, false)],
    shellOptions,
  )

  assert.deepEqual(visible, [])
})

test('hides the shell tab before the content buckets exist', () => {
  const visible = visibleWikiSidebarTabs([], shellOptions)

  assert.deepEqual(visible, [])
})

test('does not offer create actions on an empty wiki the user cannot edit', () => {
  const visible = visibleWikiSidebarTabs(
    [tab('knowledge', 0), tab('summary', 0)],
    { ...shellOptions, canEdit: false },
  )

  assert.deepEqual(visible, [])
})

test('does not add an empty knowledge tab when another tab already has pages', () => {
  const visible = visibleWikiSidebarTabs(
    [tab('knowledge', 0), tab('summary', 3)],
    shellOptions,
  )

  assert.deepEqual(visible.map(item => item.type), ['summary'])
})

test('WikiBrowser renders create actions from the shell tab and explains manual creation', () => {
  const here = dirname(fileURLToPath(import.meta.url))
  const source = readFileSync(join(here, 'WikiBrowser.vue'), 'utf8')
  const grouped = source.slice(
    source.indexOf('const groupedPages = computed'),
    source.indexOf('const hasContentPages'),
  )

  assert.match(grouped, /visibleWikiSidebarTabs\(/)
  assert.match(grouped, /shellTab:\s*KNOWLEDGE_TAB/)
  assert.match(grouped, /settledTabs:\s*CONTENT_TABS/)
  assert.doesNotMatch(grouped, /if \(total === 0\) return/)
  assert.match(source, /wikiEmptyDescription/)
  assert.match(source, /emptyDescEditable/)
  assert.match(source, /indexEmptyEditable/)
})
