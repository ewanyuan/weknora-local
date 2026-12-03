export function recordKey(record: any): string { return record?.id || 'edge:' + JSON.stringify(record) }
export function newRecord(template: any, id: string) {
  const clone = JSON.parse(JSON.stringify(template))
  if ('id' in clone) clone.id = id
  if ('as_of' in clone) clone.as_of = new Date().toLocaleDateString('sv-SE')
  if ('name' in clone) clone.name = '新节点（请填写）'
  if ('aliases' in clone) clone.aliases = []
  return clone
}

export function referencesTo(docs: any, id: string, recordPath: string, labels: any, files: any[]) {
  const found: string[] = []
  if (id.startsWith('edge:')) return found
  function walk(value: any, path: string, display: string) {
    if (path === recordPath) return
    if (Array.isArray(value)) value.forEach((item, i) => walk(item, path + '/' + i, display + (item?.name ? ' / ' + item.name : ' / 第' + (i + 1) + '项')))
    else if (value && typeof value === 'object') Object.entries(value).forEach(([key, item]) => { if (key !== 'id') walk(item, path + '/' + key, display + ' / ' + (labels[key] || '系统设置')) })
    else if (value === id) found.push(display)
  }
  Object.entries(docs).forEach(([file, value]) => walk(value, file, files.find((f: any) => f.path === file)?.title || '配置'))
  return found
}

export function removeRecord(docs: any, path: string, id: string) {
  const file = Object.keys(docs).find(name => path.startsWith(name + '/'))
  if (!file) throw new Error('记录位置不存在，请刷新后重试。')
  const keys = path.slice(file.length + 1).split('/')
  const next = JSON.parse(JSON.stringify(docs))
  let parent = next[file]
  for (const key of keys.slice(0, -1)) parent = parent[key]
  const index = Number(keys.at(-1))
  if (!Array.isArray(parent) || recordKey(parent[index]) !== id) throw new Error('记录已变化，请重新选择。')
  parent.splice(index, 1)
  return next
}
