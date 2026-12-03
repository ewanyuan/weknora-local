// A read-only view over one source-reviewed Wiki page. This is not a Neo4j
// import or an assertion that a tutorial method has passed a practical trial.
export const FAVORITES_KB_ID = '711a5cc3-31a7-4d65-a12d-aef301e105c1';
export const CURATED_GRAPH_SLUG = 'synthesis/favorites-overview';
export const CURATED_SOURCE_IDS = Object.freeze([
  '2341748c-5d5d-4b5b-ba5d-f82bf9378c0c',
  '87e986ae-35d3-4717-b6e3-e62382e038bc',
  '741978bc-71c3-4d19-8d0c-eba194c9bc3d',
]);
export const PRACTICE_KB_ID = 'ddeb2794-5fe1-449f-a765-d7a06f0cb855';
const practiceId = CURATED_SOURCE_IDS[2];
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sourceKind = source => source.knowledge_base_id === PRACTICE_KB_ID ? 'practice_record' : 'external_reference';
const authorizedSource = source => isRecord(source) && typeof source.knowledge_id === 'string' && uuidPattern.test(source.knowledge_id) && (
  source.knowledge_base_id === FAVORITES_KB_ID ||
  (source.knowledge_base_id === PRACTICE_KB_ID && source.knowledge_id === practiceId)
);

export class CuratedGraphError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'CuratedGraphError';
    this.code = code;
  }
}
const fail = (code, message) => { throw new CuratedGraphError(code, message); };
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const normalize = value => String(value ?? '').normalize('NFKC').toLocaleLowerCase().replace(/\s+/gu, ' ').trim();
const stringList = value => Array.isArray(value) && value.every(item => typeof item === 'string');
const unwrap = response => isRecord(response?.data) ? response.data : response;

function assertSource(source) {
  if (!authorizedSource(source) || source.kind !== sourceKind(source)) {
    fail('source_scope', '方法关系图含有超出收藏库原文与指定实践记录的来源，已停止显示。请回到导航页核对来源。');
  }
  if (!nonempty(source.chunk_id) || !nonempty(source.excerpt)) {
    fail('source_reference', '方法关系图的原文引用缺少片段编号或摘录，尚不能核对。请依据原文重新整理。');
  }
}

export function validateCuratedGraph(graph, kbId = FAVORITES_KB_ID) {
  if (kbId !== FAVORITES_KB_ID) fail('source_scope', '此方法关系图仅属于收藏方法库。');
  if (!isRecord(graph)) fail('missing_metadata', '导航页尚未提供方法关系图。请在原文整理完成后重新加载。');
  if (graph.schema_version !== 1 || !Array.isArray(graph.nodes) || !graph.nodes.length || !Array.isArray(graph.edges) || !graph.edges.length || !nonempty(graph.reviewed_at)) {
    fail('invalid_metadata', '方法关系图的结构或整理日期不完整，暂不能显示。');
  }
  if (!Array.isArray(graph.source_fingerprints) || !graph.source_fingerprints.length) {
    fail('invalid_metadata', '方法关系图缺少来源记录，暂不能核对。');
  }
  const fingerprintIds = new Set();
  for (const fingerprint of graph.source_fingerprints) {
    if (!authorizedSource(fingerprint)) {
      fail('source_scope', '方法关系图的来源记录超出收藏库原文与指定实践记录，已停止显示。');
    }
    if (fingerprintIds.has(fingerprint.knowledge_id) || (fingerprint.knowledge_id !== practiceId && !nonempty(fingerprint.file_hash))) {
      fail('invalid_metadata', '方法关系图的来源记录重复或缺少文件标识，暂不能核对。');
    }
    fingerprintIds.add(fingerprint.knowledge_id);
  }
  const slugs = new Set();
  for (const node of graph.nodes) {
    if (!isRecord(node) || !nonempty(node.slug) || !nonempty(node.title) || !nonempty(node.page_type) || slugs.has(node.slug)) {
      fail('invalid_metadata', '方法关系图含有缺失或重复的节点，暂不能显示。');
    }
    if ((node.attributes !== undefined && !stringList(node.attributes)) || (node.keywords !== undefined && !stringList(node.keywords))) {
      fail('invalid_metadata', '方法关系图的条件说明或搜索关键词格式有误，暂不能显示。');
    }
    if (!Array.isArray(node.sources) || node.sources.length === 0) fail('source_reference', '方法关系图有节点缺少原文依据，暂不能显示。');
    node.sources.forEach(assertSource);
    slugs.add(node.slug);
  }
  for (const edge of graph.edges) {
    if (!isRecord(edge) || !slugs.has(edge.source) || !slugs.has(edge.target) || !nonempty(edge.relation)) {
      fail('invalid_metadata', '方法关系图有关系指向不存在的节点，暂不能显示。');
    }
    if (!Array.isArray(edge.sources) || edge.sources.length === 0) fail('source_reference', '方法关系图有关系缺少原文依据，暂不能显示。');
    edge.sources.forEach(assertSource);
  }
  for (const source of [...graph.nodes, ...graph.edges].flatMap(item => item.sources)) {
    const fingerprint = graph.source_fingerprints.find(item => item.knowledge_id === source.knowledge_id);
    if (!fingerprint || fingerprint.knowledge_base_id !== source.knowledge_base_id) {
      fail('source_reference', '方法关系图有原文引用未登记对应的来源标识，暂不能核对。');
    }
  }
  return graph;
}

function matchingSlugs(graph, query) {
  const q = normalize(query);
  if (!q) return new Set(graph.nodes.map(node => node.slug));
  const tokens = q.split(/[\s，。！？、,.;:!?]+/u).filter(token => token.length >= 2);
  const matchesText = text => {
    const candidate = normalize(text);
    return candidate.includes(q) || tokens.some(token => candidate.includes(token));
  };
  const matchesKeywords = keywords => (keywords || []).some(keyword => {
    const k = normalize(keyword);
    return k.length >= 2 && (q.includes(k) || k.includes(q));
  });
  const found = new Set();
  for (const node of graph.nodes) {
    if (matchesText([node.title, ...(node.attributes || []), ...(node.keywords || [])].join(' ')) || matchesKeywords(node.keywords)) found.add(node.slug);
  }
  for (const edge of graph.edges) {
    if (matchesText([edge.relation, edge.evidence_label || '', ...(edge.sources || []).map(source => `${source.excerpt || ''} ${source.locator || ''}`)].join(' ')) || matchesKeywords(edge.keywords)) {
      found.add(edge.source);
      found.add(edge.target);
    }
  }
  return found;
}

export function sliceCuratedGraph(graph, params = {}) {
  const limit = Number.isFinite(Number(params.limit)) ? Math.max(1, Math.min(500, Math.floor(Number(params.limit)))) : 100;
  const depth = Number.isFinite(Number(params.depth)) ? Math.max(1, Math.min(2, Math.floor(Number(params.depth)))) : 1;
  const center = typeof params.center === 'string' ? params.center : '';
  const matches = matchingSlugs(graph, params.query);
  const types = Array.isArray(params.types) && params.types.length ? new Set(params.types) : null;
  const distances = new Map();
  if (center) {
    if (!graph.nodes.some(node => node.slug === center)) fail('missing_center', '这个方法节点已不在当前关系图中，请重新加载。');
    distances.set(center, 0);
    for (let level = 0; level < depth; level += 1) {
      const frontier = new Set([...distances].filter(([, distance]) => distance === level).map(([slug]) => slug));
      for (const edge of graph.edges) {
        if (frontier.has(edge.source) && !distances.has(edge.target)) distances.set(edge.target, level + 1);
        if (frontier.has(edge.target) && !distances.has(edge.source)) distances.set(edge.source, level + 1);
      }
    }
  }
  let candidates = graph.nodes.filter(node => (node.slug === center || ((!types || types.has(node.page_type)) && matches.has(node.slug))) && (!center || distances.has(node.slug)));
  if (center) candidates = candidates.sort((a, b) => distances.get(a.slug) - distances.get(b.slug));
  const nodes = candidates.slice(0, limit).map(node => ({ ...node, attributes: [...(node.attributes || [])], sources: node.sources.map(source => ({ ...source })), link_count: 0 }));
  const selected = new Set(nodes.map(node => node.slug));
  const edges = graph.edges.filter(edge => selected.has(edge.source) && selected.has(edge.target)).map(edge => ({ ...edge, provenance: edge.provenance || 'relationship', sources: edge.sources.map(source => ({ ...source })) }));
  for (const node of nodes) node.link_count = edges.filter(edge => edge.source === node.slug || edge.target === node.slug).length;
  return {
    nodes,
    edges,
    meta: {
      backend: 'curated', mode: center ? 'ego' : 'overview', total: graph.nodes.length,
      matched_count: candidates.length, returned: nodes.length, returned_relations: edges.length,
      truncated: candidates.length > nodes.length, ...(center ? { center, depth } : {}),
      reviewed_at: graph.reviewed_at,
      source_notice: `依据 ${graph.source_fingerprints.filter(source => source.knowledge_base_id === FAVORITES_KB_ID).length} 份收藏原文${graph.source_fingerprints.some(source => source.knowledge_base_id === PRACTICE_KB_ID) ? '与 1 份实践记录' : ''}整理；${graph.source_fingerprints.some(source => source.knowledge_base_id === PRACTICE_KB_ID) ? '实践仅支持注明的小样范围，其他方法仍待实际作品验证。' : '方法仍待实际作品验证。'}`,
      search_kind: 'keywords',
    },
  };
}

export function verifyCuratedSources(graph, snapshots) {
  const references = [...graph.nodes, ...graph.edges].flatMap(item => item.sources);
  for (const fingerprint of graph.source_fingerprints) {
    const snapshot = snapshots.get(fingerprint.knowledge_id);
    if (!snapshot || !isRecord(snapshot.knowledge) || !Array.isArray(snapshot.chunks)) fail('source_unavailable', '暂时无法核对来源原文，方法关系图未显示。请稍后重新加载。');
    const knowledge = snapshot.knowledge;
    if (knowledge.id !== fingerprint.knowledge_id || knowledge.knowledge_base_id !== fingerprint.knowledge_base_id) {
      fail('source_scope', '来源原件已不在约定的知识库中，请重新核对方法关系图的来源。');
    }
    if (!isRecord(knowledge.custom_metadata) || knowledge.custom_metadata.material_kind !== sourceKind(fingerprint)) {
      fail('source_identity', '来源原件的材料类型与图谱引用不一致，暂不能作为外部原文或实践依据显示。');
    }
    if (knowledge.parse_status !== 'completed') fail('source_unavailable', '来源原文尚未完成解析，暂不能核对方法关系图。');
    if ((fingerprint.knowledge_id !== practiceId || nonempty(fingerprint.file_hash)) && (!nonempty(knowledge.file_hash) || normalize(knowledge.file_hash) !== normalize(fingerprint.file_hash))) {
      fail('source_stale', '来源原件已发生变化，方法关系图需要依据原文重新整理。');
    }
    const chunks = new Map(snapshot.chunks.map(chunk => [chunk.id, chunk]));
    for (const reference of references.filter(source => source.knowledge_id === fingerprint.knowledge_id)) {
      const chunk = chunks.get(reference.chunk_id);
      if (!chunk || (chunk.knowledge_id && chunk.knowledge_id !== fingerprint.knowledge_id) || (chunk.knowledge_base_id && chunk.knowledge_base_id !== fingerprint.knowledge_base_id) || !normalize(chunk.content).includes(normalize(reference.excerpt))) {
        fail('source_stale', '来源的引用片段已变化或失效，方法关系图需要依据原文重新整理。');
      }
    }
  }
}

export async function loadCuratedGraph(kbId, params, get) {
  if (kbId !== FAVORITES_KB_ID) fail('source_scope', '此方法关系图仅属于收藏方法库。');
  let page;
  try {
    page = unwrap(await get(`/api/v1/knowledgebase/${kbId}/wiki/pages/${CURATED_GRAPH_SLUG}`));
  } catch (error) {
    if (error?.status === 404 || error?.$httpStatus === 404) fail('missing_metadata', '尚未找到方法导航页，请在原文整理完成后重新加载。');
    fail('source_unavailable', '暂时无法读取方法导航页，关系图未显示。请稍后重新加载。');
  }
  if (page?.knowledge_base_id !== kbId || page?.slug !== CURATED_GRAPH_SLUG) fail('source_scope', '方法导航页与当前收藏库不匹配，已停止显示。');
  const graph = validateCuratedGraph(page?.page_metadata?.curated_graph, kbId);
  const snapshots = new Map();
  try {
    await Promise.all(graph.source_fingerprints.map(async fingerprint => {
      const id = fingerprint.knowledge_id;
      const [knowledgeResponse, chunkResponse] = await Promise.all([
        get(`/api/v1/knowledge/${id}`),
        get(`/api/v1/chunks/${id}?page=1&page_size=100`),
      ]);
      const chunks = Array.isArray(chunkResponse?.data) ? chunkResponse.data : null;
      if (!chunks || !Number.isFinite(Number(chunkResponse.total)) || Number(chunkResponse.total) !== chunks.length) {
        fail('source_unavailable', '来源分块未完整读取，暂不能核对方法关系图。请重新整理或稍后重试。');
      }
      snapshots.set(id, { knowledge: unwrap(knowledgeResponse), chunks });
    }));
  } catch (error) {
    if (error instanceof CuratedGraphError) throw error;
    fail('source_unavailable', '暂时无法核对来源原文，方法关系图未显示。请稍后重新加载。');
  }
  verifyCuratedSources(graph, snapshots);
  const result = sliceCuratedGraph(graph, params);
  result.meta.source_check = 'matched';
  result.meta.source_check_label = '本次原文引用已核对';
  return result;
}
