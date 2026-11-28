import { inventoryMoney, inventoryUnits } from './inventory-distribution-money';

/** Technical sensitivity only; Luis must approve the business coverage policy. */
export const FUTURE_INVENTORY_POLICY = Object.freeze({ daysPerMonth: 30, referenceDays: 30, sensitivities: Object.freeze([30, 60, 90]) } as const);
export interface InventoryPeriod { year: number; month: number }
export interface FutureInventoryCost extends InventoryPeriod {
  groupId: string; value: string | number | null;
  evidence: 'projected' | 'observed' | 'certified-zero' | 'unknown' | 'source-error';
  revision: string; provenance: string; zeroCertificate?: string;
}
export interface FutureInventoryInput {
  groupId: string; close: InventoryPeriod; stock: string | number | null;
  stockState: 'compatible' | 'unknown' | 'infeasible'; stockProvenance: string;
  costs: readonly FutureInventoryCost[]; costRevision: string; horizonEnd: InventoryPeriod;
  targetDays: number; compatible: boolean;
}
export type FutureCoverageState = 'exact' | 'at-least' | 'insufficient-data' | 'insufficient-horizon' | 'invalid-stock' | 'not-evaluable';
/** Exact rational in MMCLP, including fractions below the 1e-9 input quantum. */
export interface InventoryRational { value: number; numerator: string; denominator: string }
export interface FutureInventoryAssessment {
  groupId: string; close: InventoryPeriod; stock: string | null; targetDays: number;
  coverage: { state: FutureCoverageState; days: number | null; demonstratedDays: number; reason: string };
  target: { state: 'available' | 'insufficient-data' | 'insufficient-horizon' | 'invalid-stock' | 'not-evaluable';
    inventory: InventoryRational | null; otb: InventoryRational | null; additional: InventoryRational | null; excess: InventoryRational | null; reason: string };
  provenance: string[];
}
const validPeriod = (p: InventoryPeriod) => Number.isSafeInteger(p.year) && p.year > 0 && p.year <= 9999 && Number.isInteger(p.month) && p.month >= 1 && p.month <= 12;
const serial = (p: InventoryPeriod) => p.year * 12 + p.month - 1;
const period = (n: number): InventoryPeriod => ({ year: Math.floor(n / 12), month: n % 12 + 1 });
const label = (p: InventoryPeriod) => p.month + '/' + p.year;
const denominator = BigInt(FUTURE_INVENTORY_POLICY.daysPerMonth) * 1_000_000_000n;
const rational = (n: bigint): InventoryRational => ({ value: Number(n) / Number(denominator), numerator: n.toString(), denominator: denominator.toString() });

/** Read-only evaluation: no receipts, adjustments, stock projection, allocation or network access. */
export function evaluateFutureInventory(input: FutureInventoryInput): FutureInventoryAssessment {
  const result: FutureInventoryAssessment = { groupId: input.groupId, close: { ...input.close }, stock: null, targetDays: input.targetDays,
    coverage: { state: 'not-evaluable', days: null, demonstratedDays: 0, reason: '' },
    target: { state: 'not-evaluable', inventory: null, otb: null, additional: null, excess: null, reason: '' },
    provenance: [input.stockProvenance] };
  const unavailable = (state: 'not-evaluable' | 'invalid-stock', reason: string) => {
    result.coverage = { state, days: null, demonstratedDays: 0, reason };
    result.target = { ...result.target, state, reason }; return result;
  };
  if (!input.compatible || !input.groupId || !input.costRevision || !input.stockProvenance || !validPeriod(input.close) || !validPeriod(input.horizonEnd)
    || serial(input.horizonEnd) < serial(input.close) || !Number.isSafeInteger(input.targetDays) || input.targetDays < 0)
    return unavailable('not-evaluable', 'Identidad, revisión, horizonte o parámetro de cobertura incompatible.');
  let stock: bigint;
  try { stock = inventoryUnits(input.stock, 9); } catch { return unavailable('not-evaluable', 'Stock de cierre desconocido o no numérico.'); }
  result.stock = inventoryMoney(stock, 9);
  if (stock < 0n || input.stockState === 'infeasible') return unavailable('invalid-stock', 'Stock inválido o trayectoria inviable; no se convierte en cero.');
  if (input.stockState !== 'compatible') return unavailable('not-evaluable', 'La trayectoria de inventario está incompleta.');
  const first = serial(input.close) + 1, last = serial(input.horizonEnd);
  function costAt(n: number): { value?: bigint; reason: string } {
    const at = period(n), rows = input.costs.filter(c => c.year === at.year && c.month === at.month);
    if (rows.length !== 1) return { reason: label(at) + (rows.length ? ': costo duplicado; sin deduplicación automática.' : ': falta costo comercial futuro.') };
    const c = rows[0];
    if (c.groupId !== input.groupId || c.revision !== input.costRevision || !c.provenance || !['observed', 'projected', 'certified-zero'].includes(c.evidence))
      return { reason: label(at) + ': costo desconocido, error de fuente o revisión incompatible.' };
    let value: bigint;
    try { value = inventoryUnits(c.value, 9); } catch { return { reason: label(at) + ': costo no numérico o precisión incompatible.' }; }
    if (value < 0n) return { reason: label(at) + ': costo negativo no utilizable.' };
    if (value === 0n && (c.evidence !== 'certified-zero' || !c.zeroCertificate))
      return { reason: label(at) + ': cero sin certificación explícita; no equivale a ausencia de demanda.' };
    if (c.evidence === 'certified-zero' && value !== 0n) return { reason: label(at) + ': certificación de cero incompatible con el importe.' };
    if (!result.provenance.includes(c.provenance)) result.provenance.push(c.provenance);
    return { value, reason: '' };
  }
  let remaining = stock, days = 0;
  if (first > last) result.coverage = { state: 'insufficient-horizon', days: null, demonstratedDays: 0, reason: 'No existe proyección comercial posterior al cierre.' };
  else {
    for (let n = first; n <= last; n++) {
      const c = costAt(n);
      if (c.value === undefined) { result.coverage = { state: 'insufficient-data', days: null, demonstratedDays: days, reason: c.reason }; break; }
      if (c.value > 0n && remaining < c.value) {
        result.coverage = { state: 'exact', days: days + Number(remaining) / Number(c.value) * FUTURE_INVENTORY_POLICY.daysPerMonth,
          demonstratedDays: days, reason: 'Agotamiento del stock frente al costo futuro compatible; meses de 30 días.' }; break;
      }
      remaining -= c.value; days += FUTURE_INVENTORY_POLICY.daysPerMonth;
      if (n === last) result.coverage = { state: 'at-least', days, demonstratedDays: days, reason: 'Cubre todo el consumo futuro disponible; no se conoce la demanda posterior al horizonte.' };
    }
  }
  let requiredDays = input.targetDays, numerator = 0n;
  for (let n = first; requiredDays > 0; n++) {
    if (n > last) { result.target = { ...result.target, state: 'insufficient-horizon', reason: 'Requiere proyección comercial posterior a ' + label(input.horizonEnd) + '.' }; return result; }
    const c = costAt(n);
    if (c.value === undefined) { result.target = { ...result.target, state: 'insufficient-data', reason: c.reason }; return result; }
    const take = Math.min(FUTURE_INVENTORY_POLICY.daysPerMonth, requiredDays);
    numerator += c.value * BigInt(take); requiredDays -= take;
  }
  const otb = numerator - stock * BigInt(FUTURE_INVENTORY_POLICY.daysPerMonth);
  result.target = { state: 'available', inventory: rational(numerator), otb: rational(otb), additional: rational(otb > 0n ? otb : 0n), excess: rational(otb < 0n ? -otb : 0n),
    reason: 'Referencia provisional de posición; no asigna mercadería ni constituye una orden de compra.' };
  return result;
}
