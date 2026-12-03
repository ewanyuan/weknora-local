/** Reapply only unsaved user edits after publication recovery; preserve new system fields. */
export function preserveInput(saved: any, local: any, fresh: any): any {
  const clone = (value: any) => value === undefined ? value : JSON.parse(JSON.stringify(value))
  if (JSON.stringify(saved) === JSON.stringify(local)) return fresh
  if (Array.isArray(local) && local.every(v => v && typeof v === 'object' && 'id' in v) && (local.length > 0 || saved?.some((v: any) => v && typeof v === 'object' && 'id' in v))) {
    const deletedIds = new Set((saved || []).filter((v: any) => !local.some((item: any) => item.id === v.id)).map((v: any) => v.id))
    const result = clone(fresh || []).filter((v: any) => !deletedIds.has(v.id))
    for (const item of local) {
      const before = saved?.find((v: any) => v.id === item.id)
      if (JSON.stringify(before) === JSON.stringify(item)) continue
      const index = result.findIndex((v: any) => v.id === item.id)
      if (index >= 0) result[index] = preserveInput(before, item, result[index])
      else result.push(clone(item))
    }
    return result
  }
  if (local && typeof local === 'object' && !Array.isArray(local)) {
    const result = { ...(fresh || {}) }
    for (const key of Object.keys(local)) result[key] = preserveInput(saved?.[key], local[key], fresh?.[key])
    return result
  }
  return clone(local)
}
