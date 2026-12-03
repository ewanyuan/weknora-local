export type ProposalBase = { path: string; docsText: string; before: any; active_revision: string; draft_revision: string | null }

export function proposalFailureMessage(error: any): string {
  const message = error?.message || error?.error?.message || ''
  if (error?.code === 'generation_timeout' || error?.code === 'ECONNABORTED' || error?.code === 'ETIMEDOUT' || /timeout|超时|请求超时/i.test(message)) {
    return '生成等待超时，尚未得到完整修改。输入已保留，配置未改动；请稍后重试或缩小范围。'
  }
  return message || '生成未完成，输入已保留，配置未改动。'
}

export function captureProposalBase(docs: any, versions: any, path: string): ProposalBase {
  if (!Object.hasOwn(docs, path)) throw new Error('当前分类不存在，请重新选择。')
  return { path, docsText: JSON.stringify(docs), before: JSON.parse(JSON.stringify(docs[path])), ...versions }
}

export function adoptProposal(docs: any, versions: any, base: ProposalBase, proposal: any) {
  if (JSON.stringify(docs) !== base.docsText || versions.active_revision !== base.active_revision || versions.draft_revision !== base.draft_revision) {
    throw new Error('配置已变化，未覆盖当前输入。请重新生成修改。')
  }
  if (proposal?.path !== base.path || !proposal.document || typeof proposal.document !== 'object' || Array.isArray(proposal.document)) {
    throw new Error('修改范围不正确，当前输入未改变。')
  }
  const next = JSON.parse(JSON.stringify(docs))
  next[base.path] = JSON.parse(JSON.stringify(proposal.document))
  return next
}
