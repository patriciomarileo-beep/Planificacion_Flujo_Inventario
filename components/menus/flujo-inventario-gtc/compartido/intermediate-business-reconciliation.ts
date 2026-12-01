import { inventoryMoney, inventoryUnits, quantizeInventorySource } from './inventory-distribution-money';
import type { BusinessReconciliation } from './intermediate-business-distribution-model';

/** The existing GT ledger uses 9 decimals in MM CLP: one quantum is 0.001 CLP. */
export const BUSINESS_MONEY_DECIMALS = 9;
export const BUSINESS_QUANTUM_MMCLP = 1e-9;

/** Same representation-error bound used by the commercial business validator; not a monetary override. */
export function businessFloatingTolerance(a: number, b: number, terms: number): number {
  return Math.max(1, Math.abs(a), Math.abs(b)) * Number.EPSILON * (terms + 2) * 8;
}
export function pendingBusinessReconciliation(reason: string): BusinessReconciliation {
  return { expected: null, actual: null, difference: null, floatingTolerance: 0, quantizationEnvelope: 0, state: 'pending', reason };
}
export function reconcileBusinessAmount(expected: number, actual: number, terms: number, quantizationEnvelope = 0): BusinessReconciliation {
  const floatingTolerance = businessFloatingTolerance(expected, actual, terms), difference = actual - expected;
  const valid = [expected, actual, quantizationEnvelope, floatingTolerance].every(Number.isFinite)
    && quantizationEnvelope >= 0 && Math.abs(difference) <= floatingTolerance + quantizationEnvelope;
  return { expected, actual, difference, floatingTolerance, quantizationEnvelope,
    state: valid ? 'reconciled' : 'pending', reason: valid ? null : 'Diferencia monetaria incompatible; no se normaliza ni redistribuye.' };
}
/** Check the upstream exact ledger, including its original declared residual. Never complete null GTs. */
export function validateBusinessLedger(original: number, total: string | null, unassigned: string | null, amounts: Array<string | null>) {
  if (!Number.isFinite(original) || original < 0) throw Error('Importe firmado o inválido: distribución firmada sin política de negocio aprobada.');
  const canonical = quantizeInventorySource(original, BUSINESS_MONEY_DECIMALS);
  if (total === null || unassigned === null) throw Error('Total GT o saldo comercial sin disponibilidad suficiente.');
  const source = inventoryUnits(total, BUSINESS_MONEY_DECIMALS), residual = inventoryUnits(unassigned, BUSINESS_MONEY_DECIMALS);
  if (source !== inventoryUnits(canonical.value, BUSINESS_MONEY_DECIMALS)) throw Error('El total GT no corresponde al quantum de su agregado original.');
  const known = amounts.filter((v): v is string => v !== null).map(v => inventoryUnits(v, BUSINESS_MONEY_DECIMALS));
  if (residual < 0n || known.some(v => v < 0n)) throw Error('Neto GT o saldo firmado: distribución firmada sin política de negocio aprobada.');
  const knownUnits = known.reduce((n, v) => n + v, 0n);
  if (knownUnits + residual !== source) throw Error('Los importes GT y el saldo declarado no concilian con su total; diferencia material o contrato incompleto.');
  return { canonical, knownTotal: Number(inventoryMoney(knownUnits, BUSINESS_MONEY_DECIMALS)), unassigned: Number(unassigned), quantumDelta: Math.abs(Number(total) - original) };
}
