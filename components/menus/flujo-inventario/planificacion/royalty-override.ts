import type { AccountingMarginResponse } from '@/lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import type { ScenarioMonth } from '../compartido/projection-model';

export function deriveSavedRoyalties(saved: readonly { year: number; month: number; royalty?: number | null }[], rows: readonly ScenarioMonth[],
  source: AccountingMarginResponse | null, actualKeys: ReadonlySet<string>): Record<string, number | null> {
  return Object.fromEntries(saved.flatMap(item => {
    const key = `${item.year}-${item.month}`;
    const row = rows.find(value => value.year === item.year && value.month === item.month);
    if (!row || row.actual || actualKeys.has(key)) return [];
    if (typeof item.royalty === 'number' && Number.isFinite(item.royalty)) return [[key, item.royalty]];
    const point = source?.year === item.year ? source.months.find(value => value.month === item.month) : undefined;
    const amount = point?.value, sale = row.sales, margin = row.margin;
    const royalty = typeof amount === 'number' && Number.isFinite(amount) && sale !== null && Number.isFinite(sale) && sale !== 0
      && margin !== null && Number.isFinite(margin) ? amount / sale * 100 - margin : null;
    return [[key, royalty !== null && Number.isFinite(royalty) ? royalty : null]];
  }));
}

export function withRoyaltyOverrides(source: AccountingMarginResponse | null, rows: readonly ScenarioMonth[],
  overrides: Record<string, string>): AccountingMarginResponse | null {
  if (!source) return null;
  return { ...source, months: source.months.map(point => {
    const row = rows.find(item => item.year === source.year && item.month === point.month);
    const raw = overrides[`${source.year}-${point.month}`];
    if (!row || row.actual || raw === undefined) return point;
    const royalty = raw.trim() === '' ? NaN : Number(raw);
    const valid = Number.isFinite(royalty) && row.margin !== null && Number.isFinite(row.margin)
      && row.sales !== null && Number.isFinite(row.sales) && row.sales !== 0;
    return { ...point, value: valid ? row.sales! * (row.margin! + royalty) / 100 : null, manual: true, records: 1 };
  }) };
}
