import { distributeIntermediateBusinesses } from './intermediate-business-distribution';
import type { IntermediateBusinessInput, IntermediateBusinessDistribution } from './intermediate-business-distribution-model';

export interface IntermediateBusinessPresentation {
  matrix: IntermediateBusinessDistribution | null;
  loading: boolean;
  error: string | null;
  requested: boolean;
}
/** Parent-level memo over actual inputs, not merely revision labels. No expiry or permission policy replaces the source caches. */
export function createIntermediateBusinessSession(build = distributeIntermediateBusinesses) {
  let key: string | undefined, matrix: IntermediateBusinessDistribution | undefined;
  return { read(input: IntermediateBusinessInput) {
    const next = JSON.stringify(input, (_key,value) => typeof value==='number'&&!Number.isFinite(value)
      ? { invalidNumber:String(value) } : value);
    if (next !== key || !matrix) { matrix = build(input); key = next; }
    return matrix;
  } };
}
