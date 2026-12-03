import assert from 'node:assert/strict'
import test from 'node:test'
import { captureProposalBase, adoptProposal, proposalFailureMessage } from './proposalState.ts'

const versions = { active_revision: 'v1', draft_revision: null }
const docs = { 'model/practices.yaml': { entities: [{ id: 'a', name: '原名' }] }, 'rules/tasks.yaml': { name: '其他分类的未保存输入' } }
const proposal = { path: 'model/practices.yaml', document: { entities: [{ id: 'a', name: '新名' }] } }

test('distinguishes generation timeout from unavailable model and preserves scope failures', () => {
  for (const error of [{ code: 'generation_timeout' }, { code: 'ECONNABORTED' }, { message: '请求超时，请稍后重试' }, { message: 'timeout exceeded' }]) {
    assert.match(proposalFailureMessage(error), /尚未得到完整修改/)
    assert.match(proposalFailureMessage(error), /配置未改动/)
  }
  assert.equal(proposalFailureMessage({ message: '模型暂不可用' }), '模型暂不可用')
  assert.equal(proposalFailureMessage({ message: '配置已变化' }), '配置已变化')
  assert.match(proposalFailureMessage(null), /生成未完成/)
})

test('adopts only the selected file and preserves other unsaved inputs without mutating originals', () => {
  const base = captureProposalBase(docs, versions, proposal.path)
  const next = adoptProposal(docs, versions, base, proposal)
  assert.equal(next[proposal.path].entities[0].name, '新名')
  assert.equal(next['rules/tasks.yaml'].name, docs['rules/tasks.yaml'].name)
  assert.equal(docs[proposal.path].entities[0].name, '原名')
  next[proposal.path].entities[0].name = '其他'
  assert.equal(proposal.document.entities[0].name, '新名')
})
test('rejects edits made after generating a proposal rather than overwriting them', () => {
  const base = captureProposalBase(docs, versions, proposal.path)
  const edited = structuredClone(docs); edited['rules/tasks.yaml'].name = '后来输入'
  assert.throws(() => adoptProposal(edited, versions, base, proposal), /配置已变化/)
})
test('rejects active or draft revision changes', () => {
  const base = captureProposalBase(docs, versions, proposal.path)
  assert.throws(() => adoptProposal(docs, { ...versions, active_revision: 'v2' }, base, proposal), /配置已变化/)
  assert.throws(() => adoptProposal(docs, { ...versions, draft_revision: 'new' }, base, proposal), /配置已变化/)
})
test('rejects wrong scope and malformed document responses', () => {
  const base = captureProposalBase(docs, versions, proposal.path)
  assert.throws(() => adoptProposal(docs, versions, base, { ...proposal, path: '../private.yaml' }), /修改范围/)
  assert.throws(() => adoptProposal(docs, versions, base, { ...proposal, document: [] }), /修改范围/)
})
test('does not capture a nonexistent category and copies the base document', () => {
  assert.throws(() => captureProposalBase(docs, versions, '../private.yaml'), /当前分类/)
  const base = captureProposalBase(docs, versions, proposal.path)
  base.before.entities[0].name = '改动'
  assert.equal(docs[proposal.path].entities[0].name, '原名')
})
