import { inventoryMoney, inventoryUnits, quantizeInventorySource } from './inventory-distribution-money';
import type { ObservedInventoryInput } from './observed-inventory-distribution';

export const SOURCE_SUM_QUANTIZATION = 'quantize-source-before-sum-v1';
export const FINANCIAL_SOURCE_FIELDS = ['opening','closing','receipts','adjustments','cost'] as const;
export type FinancialSourceField = typeof FINANCIAL_SOURCE_FIELDS[number];
export interface FinancialSourceQuantization {
  month: number;
  collections: ({ collection: string | null } & Record<FinancialSourceField,string|null>)[];
}
// Decimal source precision is kept outside the existing, strictly limited ledger precision.
function decimal(value: string): { units: bigint; decimals: number } {
  const match = /^([+-]?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(value);
  if (!match || value.length > 120) throw Error('Invalid source precision evidence.');
  const exponent = Number(match[4] ?? 0), fraction = match[3] ?? '';
  if (!Number.isInteger(exponent) || Math.abs(exponent) > 400) throw Error('Invalid source exponent.');
  const decimals = Math.max(0, fraction.length - exponent);
  return { units: (match[1] === '-' ? -1n : 1n) * BigInt(match[2] + fraction)
    * 10n ** BigInt(Math.max(0, exponent - fraction.length)), decimals };
}
function exactSum(values: readonly string[]): string {
  const parts = values.map(decimal), scale = Math.max(0, ...parts.map(p => p.decimals));
  return inventoryMoney(parts.reduce((n,p) => n + p.units * 10n ** BigInt(scale-p.decimals), 0n), scale);
}
export function sourceQuantizationDifference(value: string, original: string): string {
  const part = decimal(original);
  return exactSum([value, inventoryMoney(-part.units, part.decimals)]);
}
function roundedSource(value: string, decimals: number): string {
  const source = decimal(value), scale = Math.max(source.decimals, decimals);
  const signed = source.units * 10n ** BigInt(scale-source.decimals), divisor = 10n ** BigInt(scale-decimals);
  const absolute = signed < 0n ? -signed : signed;
  return inventoryMoney((signed < 0n ? -1n : 1n) * (absolute/divisor + (absolute%divisor*2n >= divisor ? 1n : 0n)), decimals);
}
/** One policy at every level: quantize each source aggregate once, then sum exact quanta.
 * The monthly source total and both precision differences remain explicit evidence. */
export function sumInventorySourceQuantization(values: readonly number[], decimals: number) {
  quantizeInventorySource(0, decimals);
  if (!values.length) throw Error('Missing source aggregates.');
  const boundaries = values.map(value => quantizeInventorySource(value, decimals));
  const original = exactSum(boundaries.map(b => b.original));
  const value = inventoryMoney(boundaries.reduce((n,b) => n + inventoryUnits(b.value, decimals), 0n), decimals);
  return { original, value, difference: sourceQuantizationDifference(value, original), aggregateValue: roundedSource(original, decimals) };
}
const inputFields = { opening:'publishedOpening', closing:'publishedClosing', receipts:'receipts', adjustments:'adjustments', cost:'financialCost' } as const;
/** An optional proof preserves older snapshots and never relaxes their existing validation. */
export function validateFinancialSourceQuantization(input: ObservedInventoryInput, proofs?: FinancialSourceQuantization[]): void {
  if (proofs === undefined) return;
  if (!Array.isArray(proofs) || proofs.length !== input.months.length || new Set(proofs.map(p => p.month)).size !== proofs.length)
    throw Error('Incomplete financial quantization evidence.');
  for (const proof of proofs) {
    const month = input.months.find(m => m.month === proof.month);
    if (!month || !Array.isArray(proof.collections) || !proof.collections.length
      || proof.collections.some(r => (r.collection !== null && typeof r.collection !== 'string')
        || FINANCIAL_SOURCE_FIELDS.some(f => r[f] !== null && (typeof r[f] !== 'string' || String(Number(r[f])) !== r[f]))))
      throw Error('Invalid financial quantization evidence.');
    if(month.coverage==='complete'&&new Set(proof.collections.map(r=>r.collection)).size!==proof.collections.length)
      throw Error('Duplicate source collection evidence.');
    for (const field of FINANCIAL_SOURCE_FIELDS) {
      const expected = month[inputFields[field]];
      if (expected === null) continue; // A proof cannot turn incomplete source coverage into a value.
      if (proof.collections.some(r => r[field] === null)) throw Error('Missing original source amount.');
      const sum = sumInventorySourceQuantization(proof.collections.map(r => Number(r[field])), input.amountDecimals);
      if (sum.value !== expected) throw Error('Source aggregates do not preserve the original inventory control.');
    }
  }
}
export function quantizeObservedFinancialControl(input:ObservedInventoryInput, proofs:FinancialSourceQuantization[]|undefined,
  month:number, field:FinancialSourceField, original:number):ReturnType<typeof quantizeInventorySource>&{quantization?:typeof SOURCE_SUM_QUANTIZATION} {
  const scalar=quantizeInventorySource(original,input.amountDecimals);
  if(proofs===undefined)return scalar;
  const proof=proofs.find(p=>p.month===month);
  if(!proof||proof.collections.some(r=>r[field]===null))throw Error('Missing original financial aggregate evidence.');
  const sum=sumInventorySourceQuantization(proof.collections.map(r=>Number(r[field])),input.amountDecimals);
  if(sum.aggregateValue!==scalar.value)throw Error('El control mensual no coincide con los agregados originales de colección.');
  return {original:scalar.original,value:sum.value,difference:sourceQuantizationDifference(sum.value,scalar.original),quantization:SOURCE_SUM_QUANTIZATION};
}
