import type { InventoryMonth } from '../../../../components/menus/flujo-inventario/compartido/demo-data';
import type { InventoryBudget } from './inventory-budget';

export const TOTAL_BRAND_VALUE = '__TOTAL_BRAND__';
export interface BrandPlanClassSource {
  className: string;
  history: InventoryMonth[];
  budget: InventoryBudget | null;
  warnings: string[];
  blocked: string[];
}
export interface BrandPlanSource {
  source: 'bigquery';
  brand: string;
  year: 2027;
  scenario: '2027_E';
  executionDate: string | null;
  snapshotTime: string | null;
  classes: BrandPlanClassSource[];
  estimatedBytes: number;
  processedBytes: number;
  billedBytes: number;
}
export interface BrandBudgetSource {
  brand: string;
  executionDate: string | null;
  snapshotTime: string | null;
  classes: InventoryBudget[];
  estimatedBytes: number;
  processedBytes: number;
  billedBytes: number;
}
export function parseBrandPlanFilters(params: URLSearchParams): { brand: string } | null {
  const brand = params.get('marca')?.trim().toUpperCase() ?? '';
  if (params.get('anio') !== '2027' || !brand || brand.length > 120
    || /[\u0000-\u001f]/.test(brand) || brand.startsWith('__')) return null;
  return { brand };
}

