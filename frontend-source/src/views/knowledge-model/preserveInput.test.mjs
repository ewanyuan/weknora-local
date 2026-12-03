import assert from 'node:assert/strict'
import test from 'node:test'
import { preserveInput } from './preserveInput.ts'

test('keeps unsaved text while adopting a newly published version field', () => {
  assert.deepEqual(preserveInput({ model_version: 'old', name: 'original' }, { model_version: 'old', name: 'my edit' }, { model_version: 'new', name: 'published' }), { model_version: 'new', name: 'my edit' })
})
test('retains new local objects and remote changes in untouched fields', () => {
  const saved = [{ id: 'one', name: 'old', definition: 'old' }]
  const local = [{ id: 'one', name: 'mine', definition: 'old' }, { id: 'new', name: 'new object' }]
  const fresh = [{ id: 'one', name: 'old', definition: 'published' }]
  assert.deepEqual(preserveInput(saved, local, fresh), [{ id: 'one', name: 'mine', definition: 'published' }, { id: 'new', name: 'new object' }])
})
test('keeps an edited list without mutating server response', () => {
  const fresh = ['published']; const result = preserveInput(['old'], ['mine'], fresh)
  assert.deepEqual(result, ['mine']); assert.deepEqual(fresh, ['published'])
})
test('accepts reactive Proxy data without erasing unsaved entity edits', () => {
  const fresh = new Proxy([{ id: 'one', name: 'published', definition: 'new' }], {})
  assert.deepEqual(preserveInput([{ id: 'one', name: 'old', definition: 'old' }], [{ id: 'one', name: 'mine', definition: 'old' }], fresh), [{ id: 'one', name: 'mine', definition: 'new' }])
})
test('preserves deliberately cleared text or selection lists', () => {
  assert.deepEqual(preserveInput(['old'], [], ['published']), [])
})
test('retains unsaved node deletion while keeping new remote nodes', () => {
  assert.deepEqual(preserveInput([{ id: 'a' }], [], [{ id: 'a' }, { id: 'remote' }]), [{ id: 'remote' }])
})
