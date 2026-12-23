import { AnnualPlanValidationError, parseAnnualPlanFilters, validateAnnualPlanMonths } from './inventory-annual-plan';
import type { AnnualPlanFilters, AnnualPlanMonth } from './inventory-annual-plan';
import { TOTAL_BRAND_VALUE } from './inventory-brand-plan';

export const ANNUAL_PLAN_VERSION_TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_FLUJO_INVENTARIO_ANUAL_VERSION';
export const ANNUAL_VERSION_COLLECTION_TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_FLUJO_INVENTARIO_ANUAL_VERSION_COLECCION';
export const VERSION_DESCRIPTION_MAX_LENGTH = 2000;
export interface AnnualPlanVersionMonth extends AnnualPlanMonth {
  accountingMarginAmount: number | null;
  accountingMarginPct: number | null;
}
export interface AnnualPlanVersionSummary extends AnnualPlanFilters {
  id: string;
  createdAt: string;
  createdBy: string;
  description: string;
}
export interface AnnualPlanVersion extends AnnualPlanVersionSummary { months: AnnualPlanVersionMonth[] }

export function parseAnnualVersionId(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) {
    throw new AnnualPlanValidationError('Identificador de versión inválido.');
  }
  return raw;
}

export function parseAnnualVersionFilters(value: { year?: unknown; brand?: unknown; className?: unknown }): AnnualPlanFilters {
  const allClasses = value.className === TOTAL_BRAND_VALUE;
  const filters = parseAnnualPlanFilters({ ...value, className: allClasses ? 'TODAS' : value.className });
  return { ...filters, className: allClasses ? TOTAL_BRAND_VALUE : filters.className };
}

export function validateVersionDescription(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > VERSION_DESCRIPTION_MAX_LENGTH || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(raw)) {
    throw new AnnualPlanValidationError(`Agrega una descripción de hasta ${VERSION_DESCRIPTION_MAX_LENGTH} caracteres.`);
  }
  return raw.trim();
}

export function validateVersionMonths(raw: unknown, year: number): AnnualPlanVersionMonth[] {
  const months = validateAnnualPlanMonths(raw, year);
  return months.map(month => {
    const original = (raw as AnnualPlanVersionMonth[]).find(point => point.month === month.month)!;
    const number = (key: 'accountingMarginAmount' | 'accountingMarginPct') => {
      const value = original[key];
      if (value === null || (typeof value === 'number' && Number.isFinite(value))) return value;
      throw new AnnualPlanValidationError(`Valor inválido en ${key}, mes ${month.month}.`);
    };
    return { ...month, accountingMarginAmount: number('accountingMarginAmount'), accountingMarginPct: number('accountingMarginPct') };
  });
}

export function confirmedVersionSummary(raw: unknown, filters: AnnualPlanFilters): AnnualPlanVersionSummary {
  if (!raw || typeof raw !== 'object') throw new Error('No se pudo confirmar la versión guardada.');
  const version = raw as AnnualPlanVersionSummary;
  if (version.year !== filters.year || version.brand !== filters.brand || version.className !== filters.className
    || typeof version.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(version.id)
    || typeof version.createdAt !== 'string' || !Number.isFinite(Date.parse(version.createdAt))
    || typeof version.createdBy !== 'string' || !version.createdBy.trim()) throw new Error('La versión recibida no corresponde a la hoja seleccionada.');
  return { year: filters.year, brand: filters.brand, className: filters.className, id: version.id,
    createdAt: version.createdAt, createdBy: version.createdBy, description: validateVersionDescription(version.description) };
}

export function confirmedAnnualVersion(raw: unknown, filters: AnnualPlanFilters): AnnualPlanVersion {
  return { ...confirmedVersionSummary(raw, filters), months: validateVersionMonths((raw as AnnualPlanVersion).months, filters.year) };
}
