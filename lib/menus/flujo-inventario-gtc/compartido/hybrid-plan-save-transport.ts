import { createHash } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { HYBRID_PLAN_LIMITS } from './hybrid-plan-persistence';
import type { HybridPreparedPlan } from './hybrid-plan-persistence';

export const HYBRID_SAVE_LIMITS = Object.freeze({
  wireBytes: 8 * 1024 * 1024, jsonBytes: HYBRID_PLAN_LIMITS.packageBytes + 64 * 1024,
  // Decimal 10 MB is the BigQuery limit. Reserve room for client/job envelope overhead.
  jobBytes: 9_500_000, detailBytes: HYBRID_PLAN_LIMITS.detailBytes,
});
export class HybridSaveError extends Error {
  readonly status: number; readonly code: string;
  constructor(status: number, code: string, message: string) { super(message); this.name = 'HybridSaveError'; this.status = status; this.code = code; }
}
export function saveAssert(test: unknown, status: number, code: string, message: string): asserts test {
  if (!test) throw new HybridSaveError(status, code, message);
}
export const saveDigest = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
export type HybridSaveLevel = 'general' | 'gender' | 'type';
export interface HybridSaveHead { id: string; count: number; updatedAt: string; contentHash: string }
export type HybridSaveHeads = Record<HybridSaveLevel, HybridSaveHead | null>;
export interface HybridSaveEnvelope { version: 1; plan: HybridPreparedPlan; expected: HybridSaveHeads }

/** Dedicated Route Handler transport, not a Server Action or the legacy 100k-character endpoint. */
export function encodeHybridSaveTransport(envelope: HybridSaveEnvelope) {
  const json = Buffer.from(JSON.stringify(envelope));
  saveAssert(json.length <= HYBRID_SAVE_LIMITS.jsonBytes, 413, 'json-size', 'El escenario supera el tama\u00f1o admitido.');
  const body = gzipSync(json, { level: 6 });
  saveAssert(body.length <= HYBRID_SAVE_LIMITS.wireBytes, 413, 'wire-size', 'El transporte supera el tama\u00f1o admitido.');
  return { body, headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip',
    'X-Hybrid-Content-SHA256': saveDigest(body) }, jsonBytes: json.length };
}
export async function decodeHybridSaveTransport(request: Request): Promise<HybridSaveEnvelope> {
  saveAssert(request.headers.get('content-encoding') === 'gzip' && request.headers.get('content-type') === 'application/json',
    415, 'encoding', 'Se requiere el transporte JSON comprimido.');
  const declared = request.headers.get('content-length');
  saveAssert(declared === null || /^\d+$/.test(declared) && Number(declared) <= HYBRID_SAVE_LIMITS.wireBytes,
    413, 'wire-size', 'El transporte supera el tama\u00f1o admitido.');
  const digest = request.headers.get('x-hybrid-content-sha256');
  saveAssert(digest && /^[a-f0-9]{64}$/.test(digest), 400, 'digest', 'Falta la huella del transporte.');
  const reader = request.body?.getReader();
  saveAssert(reader, 400, 'body', 'Falta el escenario aplicado.');
  const chunks: Uint8Array[] = []; let count = 0;
  try {
    for (;;) {
      const part = await reader.read(); if (part.done) break;
      count += part.value.byteLength;
      saveAssert(count <= HYBRID_SAVE_LIMITS.wireBytes, 413, 'wire-size', 'El transporte supera el tama\u00f1o admitido.');
      chunks.push(part.value);
    }
  } catch (error) { await reader.cancel().catch(() => {}); throw error; }
  finally { reader.releaseLock(); }
  const body = Buffer.concat(chunks);
  saveAssert((declared === null || Number(declared) === body.length) && saveDigest(body) === digest,
    400, 'digest', 'El transporte est\u00e1 incompleto o fue modificado.');
  let raw: unknown;
  try { raw = JSON.parse(gunzipSync(body, { maxOutputLength: HYBRID_SAVE_LIMITS.jsonBytes }).toString('utf8')); }
  catch { throw new HybridSaveError(400, 'compressed-json', 'Escenario comprimido inv\u00e1lido o demasiado grande.'); }
  saveAssert(raw && typeof raw === 'object' && Object.keys(raw).sort().join() === 'expected,plan,version'
    && (raw as HybridSaveEnvelope).version === 1, 400, 'envelope', 'Contrato de transporte desconocido.');
  return raw as HybridSaveEnvelope;
}
