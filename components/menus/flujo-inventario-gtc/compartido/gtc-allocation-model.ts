import { gtcHistoryKey } from './gtc-history-model';
import type { GtcHistoryFilters } from './gtc-history-model';

export interface AllocationQueryRow {
  year: number; month: number; business: string | null; selected: boolean;
  sales: number | null; records: number; invalidSales: number;
}
export interface AllocationPoint {
  month: number; business: string | null; totalSales: number | null; selectedSales: number | null;
  share: number | null; records: number; selectedRecords: number;
  status: 'available' | 'missing' | 'pending' | 'not-calculable'; warnings: string[];
}
export interface GtcAllocationResponse {
  source: 'bigquery'; kind: 'participaciones'; table: string; filters: GtcHistoryFilters; points: AllocationPoint[];
  sourceModifiedAt: string; snapshotTime: string; fetchedAt: string; expiresAt: string; estimatedBytes: number; billedBytes: number;
}
export function allocationWarnings(year: number, month: number): string[] {
  return year === 2026 && month === 9 || year === 2025 && month === 12 || year === 2022 && month === 5
    ? ['Período con incidencias de registros repetidos. No se corrigen ni deduplican importes; excluido de la propuesta automática.'] : [];
}
export function buildAllocationPoints(filters: GtcHistoryFilters, raw: AllocationQueryRow[]): AllocationPoint[] {
  const unique = new Set<string>();
  for (const row of raw) {
    const key = JSON.stringify([row.month, row.business, row.selected]);
    if (Number(row.year) !== filters.year || !Number.isInteger(row.month) || row.month < 1 || row.month > 12
      || typeof row.selected !== 'boolean' || !Number.isInteger(Number(row.records)) || Number(row.records) <= 0
      || !Number.isInteger(Number(row.invalidSales)) || Number(row.invalidSales) < 0
      || (row.business !== null && typeof row.business !== 'string') || unique.has(key)) throw new Error('Participaciones históricas incompatibles o repetidas.');
    unique.add(key);
  }
  return [...new Set(raw.map(row => row.business))].flatMap(business => Array.from({ length: 12 }, (_, i) => {
    const month = i + 1, rows = raw.filter(row => row.business === business && row.month === month);
    const selected = rows.find(row => row.selected);
    const valid = (row: AllocationQueryRow) => Number(row.invalidSales) === 0 && row.sales !== null && Number.isFinite(Number(row.sales));
    const total = rows.length > 0 && rows.every(valid) ? rows.reduce((sum, row) => sum + Number(row.sales), 0) / 1_000_000 : null;
    const amount = selected && valid(selected) ? Number(selected.sales) / 1_000_000 : null;
    const denominator = total !== null && Number.isFinite(total) ? total : null;
    const numerator = amount !== null && Number.isFinite(amount) ? amount : null;
    const warnings = allocationWarnings(filters.year, month);
    const candidate = denominator !== null && denominator > 0 && numerator !== null ? numerator / denominator : null;
    const share = candidate !== null && Number.isFinite(candidate) && candidate >= 0 && candidate <= 1 ? candidate : null;
    const status = !rows.length || !selected ? 'missing' as const : denominator === null || numerator === null ? 'pending' as const
      : share === null ? 'not-calculable' as const : 'available' as const;
    if (candidate !== null && (candidate < 0 || candidate > 1)) warnings.push('Participación fuera de 0–100%; se conservan los signos y no se distribuye el plan.');
    return { month, business, totalSales: denominator, selectedSales: numerator, share,
      records: rows.reduce((sum, row) => sum + Number(row.records), 0), selectedRecords: Number(selected?.records ?? 0), status, warnings };
  }));
}
export function isAllocationResponse(raw: unknown, filters: GtcHistoryFilters): raw is GtcAllocationResponse {
  if (!raw || typeof raw !== 'object') return false;
  const body = raw as Partial<GtcAllocationResponse>;
  const names = new Set<string>();
  return body.source === 'bigquery' && body.kind === 'participaciones' && Boolean(body.filters)
    && gtcHistoryKey(body.filters!) === gtcHistoryKey(filters) && typeof body.table === 'string'
    && typeof body.sourceModifiedAt === 'string' && Number.isFinite(Date.parse(body.sourceModifiedAt))
    && typeof body.expiresAt === 'string' && Number.isFinite(Date.parse(body.expiresAt))
    && Array.isArray(body.points) && body.points.every(point => {
      const key = JSON.stringify([point.month, point.business]); if (names.has(key)) return false; names.add(key);
      return Number.isInteger(point.month) && point.month >= 1 && point.month <= 12
        && (point.business === null || typeof point.business === 'string')
        && ['totalSales', 'selectedSales', 'share'].every(field => point[field as 'share'] === null || Number.isFinite(point[field as 'share']))
        && (point.share === null || point.share >= 0 && point.share <= 1) && Array.isArray(point.warnings)
        && Number.isInteger(point.records) && point.records >= 0 && Number.isInteger(point.selectedRecords) && point.selectedRecords >= 0;
    });
}
