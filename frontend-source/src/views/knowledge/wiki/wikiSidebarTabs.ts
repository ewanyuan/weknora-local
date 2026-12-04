export interface WikiSidebarTabCandidate {
  type: string
  total: number
  /** True once this tab's page list and folder list have both been fetched. */
  settled: boolean
}

export interface WikiSidebarTabOptions {
  canEdit: boolean
  /**
   * Tab that hosts the new-folder and new-page actions. Kept visible when an
   * editable wiki has finished loading and has no content pages or folders.
   * Empty folders only render on the knowledge tab, so this should be that tab.
   */
  shellTab: string
  /**
   * Tabs that must all be present, fetched, and empty before the shell tab is
   * shown. Waiting for every one of them avoids flashing the shell on a wiki
   * whose other tab simply has not loaded yet.
   */
  settledTabs: readonly string[]
}

/**
 * Choose the sidebar tabs to render.
 *
 * Tabs with no pages and no folders are omitted. The create actions live in
 * that tab bar, so an editable wiki that has finished loading with nothing in
 * any settled tab still keeps `shellTab`. Wikis that already have content keep
 * the previous rule: only tabs with a non-zero total are shown.
 */
export function visibleWikiSidebarTabs<T extends WikiSidebarTabCandidate>(
  tabs: readonly T[],
  options: WikiSidebarTabOptions,
): T[] {
  const withContent = tabs.filter(tab => tab.total > 0)
  if (withContent.length > 0 || !options.canEdit) return withContent

  const watched = options.settledTabs.map(type => tabs.find(tab => tab.type === type))
  if (watched.length === 0 || watched.some(tab => !tab?.settled || tab.total !== 0)) {
    return withContent
  }

  const shell = tabs.find(tab => tab.type === options.shellTab)
  if (!shell?.settled || shell.total !== 0) return withContent
  return [shell]
}
