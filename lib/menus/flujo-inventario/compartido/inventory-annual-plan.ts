import type { ScenarioMonth } from '../../../../components/menus/flujo-inventario/compartido/projection-model';
import { businessPlanTotals, validateBusinessPlan } from '../planificacion/inventory-business-plan';
import type { BusinessPlanEntry } from '../planificacion/inventory-business-plan';

export const ANNUAL_PLAN_TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_FLUJO_INVENTARIO_ANUAL';

export interface AnnualPlanFilters { year: number; brand: string; className: string }
export interface AnnualPlanMonth extends ScenarioMonth {
  royalty?: number | null;
  royaltyOverride?: number | null;
  businessDetails?: BusinessPlanEntry[];
  readOnly?: boolean;
  sourceLabel?: string;
  previousYearSales: number | null;
  variation: number | null;
  inventoryDays: number | null;
  coverageDays: number | null;
  gmroi: number | null;
}
export interface AnnualInventoryPlan extends AnnualPlanFilters {
  id: string;
  updatedAt: string;
  updatedBy: string;
  months: AnnualPlanMonth[];
}

export class AnnualPlanValidationError extends Error {}
export function parseAnnualPlanFilters(value: { year?: unknown; brand?: unknown; className?: unknown }): AnnualPlanFilters {
  const year = typeof value.year === 'string' && /^\d{4}$/.test(value.year) ? Number(value.year) : value.year;
  const dimension = (raw: unknown, max: number) => {
    if (typeof raw !== 'string') throw new AnnualPlanValidationError('Selecciona una marca y clase individuales.');
    const text = raw.trim().toUpperCase();
    if (!text || text.length > max || /[\u0000-\u001f]/.test(text) || text.startsWith('__')) {
      throw new AnnualPlanValidationError('Selecciona una marca y clase individuales.');
    }
    return text;
  };
  if (typeof year !== 'number' || !Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new AnnualPlanValidationError('El año debe estar entre 2000 y 2100.');
  }
  return { year, brand: dimension(value.brand, 120), className: dimension(value.className, 80) };
}

export function validateAnnualPlanMonths(raw: unknown, year: number): AnnualPlanMonth[] {
  if (!Array.isArray(raw) || raw.length !== 12) throw new AnnualPlanValidationError('Se requieren los 12 meses de la hoja mensual.');
  const seen = new Set<number>();
  return raw.map((item): AnnualPlanMonth => {
    if (!item || typeof item !== 'object' || item.year !== year || !Number.isInteger(item.month)
      || item.month < 1 || item.month > 12 || seen.has(item.month)) {
      throw new AnnualPlanValidationError('Los meses deben ser únicos y corresponder al año seleccionado.');
    }
    seen.add(item.month);
    const number = (field: string, min = -Number.MAX_VALUE, max = Number.MAX_VALUE): number | null => {
      const value = item[field];
      if (value === null) return null;
      if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
        throw new AnnualPlanValidationError(`Valor inválido en ${field}, mes ${item.month}. Usa un número válido o pendiente.`);
      }
      return value;
    };
    const text = (field: string, optional = false) => {
      if (optional && item[field] === undefined) return undefined;
      if (typeof item[field] !== 'string' || item[field].length > 500) throw new AnnualPlanValidationError(`Procedencia inválida: ${field}.`);
      return item[field] as string;
    };
    if (!['bridge', 'projection'].includes(item.phase) || (item.readOnly !== undefined && typeof item.readOnly !== 'boolean')
      || !Array.isArray(item.missing) || item.missing.length > 20 || item.missing.some((v: unknown) => typeof v !== 'string' || v.length > 500)) {
      throw new AnnualPlanValidationError('Estado mensual inválido.');
    }
    let businessDetails;
    try { businessDetails = validateBusinessPlan(item.businessDetails); }
    catch (error) { throw new AnnualPlanValidationError(error instanceof Error ? error.message : 'Detalle por negocio inválido.'); }
    const result: AnnualPlanMonth = { year, month: item.month, phase: item.phase, readOnly: item.readOnly ?? false,
      royalty: item.royalty === undefined ? null : number('royalty'),
      ...(item.royaltyOverride !== undefined ? { royaltyOverride: number('royaltyOverride') } : {}),
      ...(businessDetails ? { businessDetails } : {}),
      opening: number('opening'), sales: number('sales'),
      margin: number('margin'), receipts: number('receipts', item.readOnly ? -Number.MAX_VALUE : 0),
      adjustments: number('adjustments'), cost: number('cost'), closing: number('closing'),
      previousYearSales: number('previousYearSales'), variation: number('variation'), inventoryDays: number('inventoryDays'),
      coverageDays: number('coverageDays'), gmroi: number('gmroi'),
      salesOrigin: text('salesOrigin')!, receiptsOrigin: text('receiptsOrigin')!, marginOrigin: text('marginOrigin', true),
      costOrigin: text('costOrigin', true),
      sourceLabel: text('sourceLabel', true), missing: [...item.missing] };
    if (businessDetails) {
      const totals = businessPlanTotals(businessDetails);
      for (const field of ['sales', 'cost', 'margin'] as const) {
        const actual = result[field], expected = totals[field];
        if (actual === expected) continue;
        if (actual === null || expected === null || Math.abs(actual - expected) > 1e-8 * Math.max(1, Math.abs(expected))) {
          throw new AnnualPlanValidationError(`El total de ${field} del mes ${item.month} no coincide con el detalle por negocio.`);
        }
      }
    }
    return result;
  }).sort((a, b) => a.month - b.month);
}
