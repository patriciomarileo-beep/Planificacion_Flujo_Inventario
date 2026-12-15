import type { ScenarioMonth } from './projection-model';

type MonetaryField = 'opening' | 'sales' | 'receipts' | 'adjustments' | 'cost' | 'closing';
const fields: MonetaryField[] = ['opening', 'sales', 'receipts', 'adjustments', 'cost', 'closing'];

/** Consolidate already calculated per-brand calendars without replacing missing amounts with zero. */
export function allBrandsCalendars(calendars: readonly { brand: string; months: readonly ScenarioMonth[] }[],
  years: readonly number[], options: { missingAsZero?: boolean } = {}): ScenarioMonth[] {
  if (!calendars.length) return [];
  if (new Set(calendars.map(item => item.brand)).size !== calendars.length) throw new Error('Marca duplicada en el consolidado.');
  const indexes = calendars.map(({ months }) => {
    const index = new Map<string, ScenarioMonth>();
    for (const row of months) {
      const key = `${row.year}-${row.month}`;
      if (index.has(key)) throw new Error('Mes duplicado en el calendario de una marca.');
      index.set(key, row);
    }
    return index;
  });
  return [...new Set(years)].sort((a, b) => a - b).flatMap(year => Array.from({ length: 12 }, (_, index): ScenarioMonth => {
    const month = index + 1;
    const rows = indexes.map(item => item.get(`${year}-${month}`));
    const values = Object.fromEntries(fields.map(field => {
      const points = rows.map(row => row?.[field]);
      const total = options.missingAsZero || points.every((value): value is number => typeof value === 'number' && Number.isFinite(value))
        ? points.reduce<number>((sum, value) => sum + (typeof value === 'number' && Number.isFinite(value) ? value : 0), 0) : null;
      return [field, total !== null && Number.isFinite(total) ? total : null];
    })) as Record<MonetaryField, number | null>;
    const margin = values.sales !== null && values.sales !== 0 && values.cost !== null
      ? (1 - values.cost / values.sales) * 100 : null;
    const missingDetails = options.missingAsZero ? calendars.flatMap((calendar, index) => {
      const missingFields = fields.filter(field => typeof rows[index]?.[field] !== 'number' || !Number.isFinite(rows[index]![field]));
      const nested = rows[index]?.missing ?? [];
      return [...(missingFields.length ? [`${calendar.brand}: ${missingFields.join(', ')}`] : []),
        ...nested.filter(item => item.startsWith('Datos faltantes considerados cero:')).map(item => `${calendar.brand}: ${item}`)];
    }) : [];
    const origin = `Consolidado de ${calendars.length} marcas · ${month}/${year} · Importes sin redondear`
      + (missingDetails.length ? ` · Datos faltantes considerados cero: ${missingDetails.join('; ')}` : '');
    return { year, month, phase: rows.every(row => row?.phase === 'bridge') ? 'bridge' : 'projection', readOnly: true,
      ...values, margin: margin !== null && Number.isFinite(margin) ? margin : null,
      salesOrigin: origin, costOrigin: origin, marginOrigin: origin, receiptsOrigin: origin, sourceLabel: origin,
      missing: [...fields.filter(field => values[field] === null).map(field => `${field}: datos pendientes en una o más marcas`), ...missingDetails] };
  }));
}
