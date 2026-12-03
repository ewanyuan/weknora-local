import { get } from '../../utils/request';
import type { WikiGraphData, WikiGraphQueryParams } from '../wiki';
import newSystem from '@/new-system.json';
import type {SemanticWikiRef} from '@/views/knowledge-model/semantic-api';
import { FAVORITES_KB_ID, loadCuratedGraph } from './curated-graph.mjs';

export interface Neo4jGraphSource {
  chunk_id?: string;
  knowledge_id: string;
  knowledge_base_id?: string;
  title: string;
  chunk_index?: number;
  excerpt?: string;
  locator?: string;
  as_of?: string;
  kind?: string;
}
export type Neo4jGraphNode = WikiGraphData['nodes'][number] & {
  attributes: string[];
  sources: Neo4jGraphSource[];
  wiki_refs?: SemanticWikiRef[];
};
export type Neo4jGraphEdge = WikiGraphData['edges'][number] & {
  relation: string;
  evidence_label?: string;
  as_of?: string;
  sources: Neo4jGraphSource[];
  provenance: 'relationship' | 'shared_passage' | 'document';
};
export interface Neo4jGraphData extends WikiGraphData {
  nodes: Neo4jGraphNode[];
  edges: Neo4jGraphEdge[];
  meta: WikiGraphData['meta'] & {
    backend: 'neo4j' | 'curated'; returned_relations: number; disabled?: boolean;
    source_check?: 'matched'; source_check_label?: string; source_notice?: string; reviewed_at?: string;
  };
}

export function getNeo4jGraph(kbId: string, params?: WikiGraphQueryParams & { query?: string }) {
  if (kbId === FAVORITES_KB_ID) return loadCuratedGraph(kbId, params, get);
  const query = new URLSearchParams();
  if (params) {
    if (params.center) query.set('center', params.center);
    if (params.query) query.set('query', params.query);
    if (params.depth !== undefined) query.set('depth', String(Math.min(2, params.depth)));
    if (params.limit !== undefined) query.set('limit', String(Math.min(500, params.limit)));
    if (params.types?.length) query.set('types', params.types.filter(t => t !== 'index').join(','));
  }
  if ([newSystem.personalKB,newSystem.referenceKB].includes(kbId)) {
    query.set('knowledge_base_id',kbId);
    return get(`/api/v1/knowledge-model/graph?${query.toString()}`);
  }
  const qs = query.toString();
  return get(`/api/v1/knowledge-bases/${encodeURIComponent(kbId)}/neo4j-graph${qs ? '?' + qs : ''}`);
}
