import type { RelationKind } from './types';
import { RELATION_LABEL } from './labels';

export function newId(): string {
  return crypto.randomUUID();
}

function toUuid(bytes: Uint8Array): string {
  const b = Array.from(bytes.slice(0, 16));
  // RFC 9562 version 8 (custom) with the RFC variant bits.
  b[6] = (b[6]! & 0x0f) | 0x80;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = b.map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Symmetric relations are stored with the endpoints in a fixed order, so
 * "A similar to B" and "B similar to A" are the same row.
 */
export function canonicalEndpoints(fromId: string, toId: string, kind: RelationKind): [string, string] {
  if (RELATION_LABEL[kind].symmetric && toId < fromId) return [toId, fromId];
  return [fromId, toId];
}

/**
 * A relation's id is derived from what it links. Two devices that create the
 * same relation offline produce the same row, and re-adding a deleted relation
 * revives it instead of piling up duplicates.
 */
export async function relationId(fromId: string, toId: string, kind: RelationKind): Promise<string> {
  const [a, b] = canonicalEndpoints(fromId, toId, kind);
  const data = new TextEncoder().encode(`relation|${a}|${b}|${kind}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return toUuid(new Uint8Array(digest));
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(s: unknown): s is string {
  return typeof s === 'string' && UUID_RE.test(s);
}
