import test from 'node:test';
import assert from 'node:assert/strict';
import { FAVORITES_KB_ID as kb, PRACTICE_KB_ID as practiceKB, CURATED_SOURCE_IDS as ids, CURATED_GRAPH_SLUG as slug, validateCuratedGraph, sliceCuratedGraph, loadCuratedGraph, verifyCuratedSources } from './curated-graph.mjs';

const sourceKB = index => index === 2 ? practiceKB : kb;
const reference = (index = 0) => ({ knowledge_base_id: sourceKB(index), knowledge_id: ids[index], kind: index === 2 ? 'practice_record' : 'external_reference', chunk_id: `chunk-${index}`, title: `来源${index}`, excerpt: '停顿用于人物表演', locator: 'A-F5 / 01:20' });
function fixture() {
  const node = (slug, title, page_type, keywords = []) => ({ slug, title, page_type, attributes: ['前提：先做小样'], keywords, sources: [reference()] });
  return {
    schema_version: 1, reviewed_at: '2026-10-21T00:00:00Z',
    source_fingerprints: ids.map((id, index) => ({ knowledge_id: id, knowledge_base_id: sourceKB(index), file_hash: `hash-${index}`, content_sha256: 'retained-only', chunk_fingerprint: 'retained-only' })),
    nodes: [node('problem', '人物说话生硬', 'summary', ['人物说话', '人物表演']), node('method', '使用停顿', 'concept', ['停顿']), node('condition', '先明确情绪', 'entity'), node('tool', '编辑器', 'comparison'), node('validation', '仅小样核验', 'synthesis')],
    edges: [
      { source: 'problem', target: 'method', relation: '可尝试', evidence_label: '调整标点制造节奏', sources: [reference()] },
      { source: 'method', target: 'condition', relation: '适用前提', sources: [reference()] },
      { source: 'condition', target: 'tool', relation: '使用工具', sources: [reference(1)] },
    ],
  };
}
function snapshots() {
  return new Map(ids.map((id, index) => [id, { knowledge: { id, knowledge_base_id: sourceKB(index), parse_status: 'completed', file_hash: `hash-${index}`, custom_metadata: { material_kind: index === 2 ? 'practice_record' : 'external_reference' } }, chunks: [{ id: `chunk-${index}`, knowledge_id: id, knowledge_base_id: sourceKB(index), content: '原文：停顿用于人物表演。' }] }]));
}
function mockGet(graph = fixture(), options = {}) {
  const records = snapshots();
  options.adjust?.(records);
  const calls = [];
  const get = async url => {
    calls.push(url);
    if (url.includes('/wiki/pages/')) return { knowledge_base_id: kb, slug, page_metadata: { curated_graph: graph } };
    if (options.failSources) throw new Error('unavailable');
    const id = ids.find(id => url.includes(id));
    const record = records.get(id);
    assert.ok(record, `unexpected URL: ${url}`);
    if (url.includes('/knowledge/')) return { success: true, data: record.knowledge };
    return { success: true, data: record.chunks, total: options.total ?? record.chunks.length };
  };
  return { get, calls };
}

test('missing metadata fails explicitly', () => {
  assert.throws(() => validateCuratedGraph(undefined), { code: 'missing_metadata' });
});
test('cross-library or invalid-document sources are refused before fetching them', async () => {
  for (const invalid of [{ knowledge_base_id: 'personal-kb' }, { knowledge_id: 'other-doc' }]) {
    const graph = fixture();
    Object.assign(graph.edges[0].sources[0], invalid);
    const { get, calls } = mockGet(graph);
    await assert.rejects(loadCuratedGraph(kb, {}, get), { code: 'source_scope' });
    assert.equal(calls.length, 1);
  }
});
test('source fingerprints cannot authorize another library', () => {
  const graph = fixture();
  graph.source_fingerprints[0].knowledge_base_id = 'another-kb';
  assert.throws(() => validateCuratedGraph(graph), { code: 'source_scope' });
});
test('an empty placeholder is not reported as a completed curated graph', () => {
  const graph = fixture(); graph.nodes = []; graph.edges = [];
  assert.throws(() => validateCuratedGraph(graph), { code: 'invalid_metadata' });
});
test('duplicate nodes and dangling original edges are rejected', () => {
  const graph = fixture();
  graph.nodes.push({ ...graph.nodes[0] });
  assert.throws(() => validateCuratedGraph(graph), { code: 'invalid_metadata' });
  const other = fixture(); other.edges[0].target = 'missing';
  assert.throws(() => validateCuratedGraph(other), { code: 'invalid_metadata' });
});
test('natural question matches explicit aliases without claiming semantic search', () => {
  const result = sliceCuratedGraph(fixture(), { query: '人物说话很生硬该怎么处理？' });
  assert.ok(result.nodes.some(node => node.slug === 'problem'));
  assert.equal(result.meta.search_kind, 'keywords');
});
test('title, attributes and relation evidence are searchable', () => {
  for (const query of ['人物说话生硬', '先做小样']) assert.ok(sliceCuratedGraph(fixture(), { query }).nodes.length);
  const graph = sliceCuratedGraph(fixture(), { query: '调整标点' });
  assert.deepEqual(graph.nodes.map(node => node.slug), ['problem', 'method']);
  assert.equal(graph.edges.length, 1);
  assert.equal(sliceCuratedGraph(fixture(), { query: '不存在的线索' }).nodes.length, 0);
});
test('type and limit filters never retain dangling edges', () => {
  for (const params of [{ types: ['concept'] }, { limit: 1 }, { types: ['summary', 'concept'], limit: 1 }]) {
    const graph = sliceCuratedGraph(fixture(), params);
    const slugs = new Set(graph.nodes.map(node => node.slug));
    assert.ok(graph.edges.every(edge => slugs.has(edge.source) && slugs.has(edge.target)));
  }
  assert.equal(sliceCuratedGraph(fixture(), { limit: 1 }).meta.truncated, true);
});
test('one- and two-hop neighborhoods are bounded and keep the center first', () => {
  assert.deepEqual(sliceCuratedGraph(fixture(), { center: 'problem', depth: 1 }).nodes.map(node => node.slug), ['problem', 'method']);
  assert.deepEqual(sliceCuratedGraph(fixture(), { center: 'problem', depth: 2 }).nodes.map(node => node.slug), ['problem', 'method', 'condition']);
  const filtered = sliceCuratedGraph(fixture(), { center: 'problem', depth: 2, types: ['entity'], limit: 1 });
  assert.equal(filtered.nodes[0].slug, 'problem');
  assert.equal(filtered.edges.length, 0);
});
test('the graph and sources are not mutated by slicing', () => {
  const graph = fixture(); const original = JSON.stringify(graph);
  const result = sliceCuratedGraph(graph, { center: 'method' });
  result.nodes[0].attributes.push('temporary');
  result.nodes[0].sources[0].excerpt = 'temporary';
  assert.equal(JSON.stringify(graph), original);
});
test('live verification compares file identity and exact referenced chunks', () => {
  verifyCuratedSources(fixture(), snapshots());
  for (const change of [record => { record.knowledge.file_hash = 'changed'; }, record => { record.chunks[0].content = 'changed'; }, record => { record.chunks = []; }]) {
    const records = snapshots(); change(records.get(ids[0]));
    assert.throws(() => verifyCuratedSources(fixture(), records), { code: 'source_stale' });
  }
});
test('unparsed or moved source documents cannot be marked matched', () => {
  const records = snapshots(); records.get(ids[0]).knowledge.parse_status = 'processing';
  assert.throws(() => verifyCuratedSources(fixture(), records), { code: 'source_unavailable' });
  records.get(ids[0]).knowledge.knowledge_base_id = 'different-kb';
  assert.throws(() => verifyCuratedSources(fixture(), records), { code: 'source_scope' });
});
test('loading uses the native Wiki page and original document scope, with a narrow evidence label', async () => {
  const { get, calls } = mockGet();
  const graph = await loadCuratedGraph(kb, { center: 'problem' }, get);
  assert.equal(graph.meta.backend, 'curated');
  assert.equal(graph.meta.source_check, 'matched');
  assert.equal(graph.meta.source_check_label, '本次原文引用已核对');
  assert.ok(graph.meta.source_notice.includes('仍待实际作品验证'));
  assert.equal(calls.length, 7);
  assert.ok(!calls.some(url => url.includes('neo4j') || url.includes('knowledge-model')));
});
test('incomplete pagination, unavailable APIs and changed sources reject instead of falling back', async () => {
  for (const options of [{ total: 101 }, { failSources: true }, { adjust: records => { records.get(ids[0]).knowledge.file_hash = 'changed'; } }]) {
    const { get } = mockGet(fixture(), options);
    await assert.rejects(loadCuratedGraph(kb, {}, get), error => ['source_unavailable', 'source_stale'].includes(error.code));
  }
});
test('a later fetch rechecks changed sources instead of returning a cached success', async () => {
  await loadCuratedGraph(kb, {}, mockGet().get);
  const changed = mockGet(fixture(), { adjust: records => { records.get(ids[0]).chunks[0].content = 'changed'; } });
  await assert.rejects(loadCuratedGraph(kb, {}, changed.get), { code: 'source_stale' });
});
test('only the exact practice record can cross libraries and it must retain its kind', () => {
  const graph = fixture(); graph.nodes[4].sources = [reference(2)];
  graph.source_fingerprints[2].file_hash = '';
  validateCuratedGraph(graph);
  const records = snapshots(); records.get(ids[2]).knowledge.file_hash = '';
  verifyCuratedSources(graph, records);
  graph.nodes[4].sources[0].kind = 'external_reference';
  assert.throws(() => validateCuratedGraph(graph), { code: 'source_scope' });
  graph.nodes[4].sources[0] = { ...reference(2), knowledge_base_id: kb };
  assert.throws(() => validateCuratedGraph(graph), { code: 'source_scope' });
});
test('manual practice without a file hash still rejects a stale excerpt', () => {
  const graph = fixture(); graph.nodes[4].sources = [reference(2)];
  graph.source_fingerprints[2].file_hash = '';
  const records = snapshots(); records.get(ids[2]).knowledge.file_hash = '';
  records.get(ids[2]).chunks[0].content = 'The practice record was changed.';
  assert.throws(() => verifyCuratedSources(graph, records), { code: 'source_stale' });
});
test('new external originals in the same library can be added without a code change', async () => {
  const graph = fixture();
  const id = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const source = { ...reference(), knowledge_id: id, chunk_id: 'new-chunk' };
  graph.nodes.push({ slug: 'new-method', title: '新收藏方法', page_type: 'concept', attributes: [], sources: [source] });
  graph.edges.push({ source: 'problem', target: 'new-method', relation: '提供另一种方法', sources: [source] });
  graph.source_fingerprints.push({ knowledge_id: id, knowledge_base_id: kb, file_hash: 'new-hash' });
  validateCuratedGraph(graph);
  const original = mockGet(graph);
  const get = async url => {
    if (url.includes(id) && url.includes('/knowledge/')) return { data: { id, knowledge_base_id: kb, file_hash: 'new-hash', parse_status: 'completed', custom_metadata: { material_kind: 'external_reference' } } };
    if (url.includes(id) && url.includes('/chunks/')) return { data: [{ id: 'new-chunk', knowledge_id: id, knowledge_base_id: kb, content: source.excerpt }], total: 1 };
    return original.get(url);
  };
  const result = await loadCuratedGraph(kb, {}, get);
  assert.ok(result.nodes.some(node => node.slug === 'new-method'));
  assert.ok(result.meta.source_notice.includes('3 份收藏原文'));
});
test('one-source graphs are allowed but every cited source must have a fingerprint', () => {
  const graph = fixture();
  graph.edges.forEach(edge => { edge.sources = [reference()]; });
  graph.source_fingerprints = [graph.source_fingerprints[0]];
  validateCuratedGraph(graph);
  graph.nodes[0].sources = [reference(1)];
  assert.throws(() => validateCuratedGraph(graph), { code: 'source_reference' });
});
test('source identity is checked against current document custom metadata', () => {
  const records = snapshots();
  records.get(ids[0]).knowledge.custom_metadata.material_kind = 'practice_record';
  assert.throws(() => verifyCuratedSources(fixture(), records), { code: 'source_identity' });
  delete records.get(ids[0]).knowledge.custom_metadata;
  assert.throws(() => verifyCuratedSources(fixture(), records), { code: 'source_identity' });
});
