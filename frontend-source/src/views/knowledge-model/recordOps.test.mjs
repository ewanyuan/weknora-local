import assert from 'node:assert/strict'
import test from 'node:test'
import { newRecord, referencesTo, removeRecord } from './recordOps.ts'

test('creates an independent node with generated id and cleared aliases', () => {
  const original = { id: 'old', name: '旧名', aliases: ['旧名'], definition: '说明' }
  const created = newRecord(new Proxy(original, {}), 'user_abc')
  assert.equal(created.name, '新节点（请填写）'); assert.deepEqual(created.aliases, [])
  assert.equal(original.id, 'old'); assert.equal(created.definition, '说明')
})
test('reports exact references, excluding own record and identifier fields', () => {
  const docs = { 'model/a.yaml': { entities: [{ id: 'a', name: '甲', parent_id: 'a' }] }, 'model/r.yaml': { relations: [{ id: 'r', from: 'a', to: 'b' }] }, 'rules/t.yaml': { default_channel_ids: ['a'] } }
  assert.equal(referencesTo(docs, 'a', 'model/a.yaml/entities/0', {}, []).length, 2)
  assert.equal(referencesTo(docs, 'ab', '', {}, []).length, 0)
})
test('removes the last node without mutating the source', () => {
  const docs = { 'model/a.yaml': { entities: [{ id: 'a' }] } }
  assert.deepEqual(removeRecord(docs, 'model/a.yaml/entities/0', 'a')['model/a.yaml'].entities, [])
  assert.equal(docs['model/a.yaml'].entities.length, 1)
  assert.throws(() => removeRecord(docs, 'model/a.yaml/entities/0', 'b'))
})
