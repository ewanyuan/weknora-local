const priorities = new Map<string, number>([
  ['主题', 0], ['项目', 1], ['身份', 2], ['内容', 3], ['用途', 4],
  ['类型', 6], ['来源', 7], ['归属', 8],
]);

/** Prefer useful content labels without mutating saved tag order or membership. */
export function orderDocumentTags<T extends { name: string }>(tags: readonly T[]): T[] {
  return tags.map((tag, index) => ({ tag, index }))
    .sort((a, b) => {
      const left = priorities.get(a.tag.name.split(':')[0]) ?? 5;
      const right = priorities.get(b.tag.name.split(':')[0]) ?? 5;
      return left - right || a.index - b.index;
    })
    .map(({ tag }) => tag);
}
