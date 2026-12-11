import { inventoryMoney, inventoryUnits } from './inventory-distribution-money';
import type { TbxNormalizedMoney, TbxOriginalMoneyUnit } from './planning-tbx-model';

export const TBX_UNIT_NOTICE = 'MM CLP bajo hipótesis experimental CLP: unidad de origen sin confirmar. Conversión única ÷ 1.000.000; no certifica equivalencia financiera.';
export const TBX_SCALE_NOTICE = 'Recepción julio/agosto 2026: escala incompatible pendiente de negocio. Sin corrección adicional por 1.000; excluida de acumulados financieros.';

/** BigQuery NUMERIC has at most nine decimal places. Keep all of them after /1e6.
 * Only the existing numeric presentation/calculation boundary receives a Number.
 */
export function normalizeTbxMoney(raw: string | number | null, provenance: string,
  originalUnit: TbxOriginalMoneyUnit = 'unknown', incompatibleScale = false): TbxNormalizedMoney {
  if (!['CLP','unknown'].includes(originalUnit)) throw Error('Unidad monetaria TBX no soportada.');
  if (raw !== null && typeof raw !== 'string' && typeof raw !== 'number') throw Error('El importe TBX ya normalizado no puede convertirse otra vez.');
  const result: TbxNormalizedMoney = { kind: 'tbx-normalized-money', originalAmount: raw === null ? null : String(raw),
    originalUnit, assumedUnit: originalUnit === 'unknown' ? 'CLP' : null, conversionFactor: '0.000001', normalizedUnit: 'MMCLP',
    normalizedExact: null, value: null, validation: raw === null ? 'missing' : 'invalid', financialCompatible: false, provenance };
  if (raw === null) return result;
  try {
    const units = inventoryUnits(raw, 9), exact = inventoryMoney(units, 15), value = Number(exact);
    if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) return result;
    return { ...result, normalizedExact: exact, value,
      validation: incompatibleScale ? 'incompatible-scale' : originalUnit === 'CLP' ? 'declared-clp' : 'conditional-clp',
      financialCompatible: !incompatibleScale };
  } catch { return result; }
}

/** Sum original decimal quanta, never rounded display values or normalized Numbers. */
export function sumTbxMoney(amounts: readonly TbxNormalizedMoney[], provenance: string): TbxNormalizedMoney {
  const unit = amounts.length > 0 && amounts.every(a => a.originalUnit === 'CLP') ? 'CLP' : 'unknown';
  if (!amounts.length || amounts.some(a => a.normalizedExact === null || a.originalAmount === null))
    return { ...normalizeTbxMoney(null, provenance, unit), validation: amounts.length ? 'invalid' : 'missing' };
  const raw = inventoryMoney(amounts.reduce((sum, a) => sum + inventoryUnits(a.originalAmount, 9), 0n), 9);
  return normalizeTbxMoney(raw, provenance, unit, amounts.some(a => a.validation === 'incompatible-scale'));
}

export function tbxMoneyExplanation(amount: TbxNormalizedMoney): string {
  return `Original: ${amount.originalAmount ?? 'Nulo'}; unidad original: ${amount.originalUnit === 'unknown' ? 'desconocida' : amount.originalUnit}. `
    + `Factor: ${amount.conversionFactor}; normalizado: ${amount.normalizedExact ?? 'Pendiente'} MM CLP. `
    + `Validación: ${amount.validation}. ${TBX_UNIT_NOTICE} `
    + (amount.validation === 'incompatible-scale' ? TBX_SCALE_NOTICE : '');
}
