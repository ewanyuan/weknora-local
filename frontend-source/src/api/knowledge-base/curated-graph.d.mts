import type { Neo4jGraphData } from './neo4j';
import type { WikiGraphQueryParams } from '../wiki';
export const FAVORITES_KB_ID: string;
export const CURATED_GRAPH_SLUG: string;
export const CURATED_SOURCE_IDS: readonly string[];
export const PRACTICE_KB_ID: string;
export class CuratedGraphError extends Error { code: string; constructor(code: string, message: string); }
export function validateCuratedGraph(graph: unknown, kbId?: string): any;
export function sliceCuratedGraph(graph: any, params?: WikiGraphQueryParams & { query?: string }): Neo4jGraphData;
export function verifyCuratedSources(graph: any, snapshots: Map<string, any>): void;
export function loadCuratedGraph(kbId: string, params: (WikiGraphQueryParams & { query?: string }) | undefined, get: (url: string) => Promise<any>): Promise<Neo4jGraphData>;
