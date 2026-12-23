import type { ScenarioMonth } from '../../../../components/menus/flujo-inventario/compartido/projection-model';
import { businessPlanTotals, validateBusinessPlan } from '../planificacion/inventory-business-plan';
import type { BusinessPlanEntry } from '../planificacion/inventory-business-plan';

export const ANNUAL_PLAN_TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_FLUJO_INVENTARIO_ANUAL';
export const ANNUAL_RECEIPT_COLLECTION_TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_FLUJO_INVENTARIO_ANUAL_COLECCION';

export interface AnnualPlanFilters { year: number; brand: string; className: string }
export interface ReceiptCollectionDetail { collection: string | null; value: number; sources: string[] }
export interface AnnualPlanMonth extends ScenarioMonth {
  royalty?: number | null;
  royaltyOverride?: number | null;
  businessDetails?: BusinessPlanEntry[];
  receiptCollectionDetails?: ReceiptCollectionDetail[];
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
    let receiptCollectionDetails: ReceiptCollectionDetail[] | undefined;
    if (item.receiptCollectionDetails !== undefined) {
      if (!Array.isArray(item.receiptCollectionDetails) || item.receiptCollectionDetails.length > 1000) throw new AnnualPlanValidationError('Detalle de ingresos por colección inválido.');
      const names = new Set<string | null>();
      receiptCollectionDetails = item.receiptCollectionDetails.map((entry: unknown) => {
        if (!entry || typeof entry !== 'object') throw new AnnualPlanValidationError('Detalle de ingresos por colección inválido.');
        const row = entry as Record<string, unknown>;
        if ((row.collection !== null && (typeof row.collection !== 'string' || !row.collection.trim() || row.collection.length > 500))
          || typeof row.value !== 'number' || !Number.isFinite(row.value) || !Array.isArray(row.sources)
          || row.sources.length > 20 || row.sources.some((source: unknown) => typeof source !== 'string' || !source.trim() || source.length > 500)
          || names.has(row.collection as string | null)) throw new AnnualPlanValidationError('Detalle de ingresos por colección inválido.');
        names.add(row.collection as string | null);
        return { collection: row.collection as string | null, value: row.value, sources: [...row.sources] as string[] };
      });
    }
    const result: AnnualPlanMonth = { year, month: item.month, phase: item.phase, readOnly: item.readOnly ?? false,
      royalty: item.royalty === undefined ? null : number('royalty'),
      ...(item.royaltyOverride !== undefined ? { royaltyOverride: number('royaltyOverride') } : {}),
      ...(businessDetails ? { businessDetails } : {}),
      ...(receiptCollectionDetails !== undefined ? { receiptCollectionDetails } : {}),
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
    if (receiptCollectionDetails?.some(entry => entry.sources.includes('MANUAL'))) {
      const total = receiptCollectionDetails.reduce((sum, entry) => sum + entry.value, 0);
      if (result.receipts === null || Math.abs(result.receipts - total) > 1e-8 * Math.max(1, Math.abs(total))) {
        throw new AnnualPlanValidationError(`El ingreso del mes ${item.month} debe coincidir con la suma de las colecciones.`);
      }
    }
    return result;
  }).sort((a, b) => a.month - b.month);
}
