'use client';

import { useEffect, useState } from 'react';
import type { AccountingMarginResponse } from '@/lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import { accountingMarginRow } from '../planificacion/accounting-margin-row';
import { MonthlyPlanningReferenceRow } from '../planificacion/monthly-planning-grid';
import { withRoyaltyOverrides } from '../planificacion/royalty-override';
import type { ConsolidationSnapshot } from './flujo-inventario-proyecciones';
import { planningFetch } from './planning-data-cache';
import { usePlanningRevision } from './use-planning-cache';

export function ConsolidatedAccountingHistory({ brands, className, year, snapshots }: {
  brands: string[]; className: string; year: number; snapshots: Record<string, ConsolidationSnapshot>;
}) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ key: string; sources: AccountingMarginResponse[] | null; error: string | null } | null>(null);
  const revision = usePlanningRevision('toolbox');
  const brandsKey = JSON.stringify(brands);
  const key = JSON.stringify([brandsKey, className, year, revision, attempt]);
  useEffect(() => {
    let cancelled = false;
    const selected = JSON.parse(brandsKey) as string[];
    const results: AccountingMarginResponse[] = new Array(selected.length);
    let next = 0;
    async function worker() {
      while (!cancelled && next < selected.length) {
        const index = next++, brand = selected[index];
        const params = new URLSearchParams({ marca: brand, clase: className, anio: String(year),
          fuente: 'real-fr-estimate-value', historico: '1' });
        const result = await planningFetch(`/api/inventory-accounting-margin?${params}`, attempt > 0);
        const body = await result.json();
        if (!result.ok || body.source !== 'bigquery' || body.brand !== brand || body.className !== className
          || body.year !== year || body.scenario !== `${year}E` || !Array.isArray(body.months) || body.months.length !== 12) {
          throw new Error(body.error || `Margen contable incompatible para ${brand}.`);
        }
        results[index] = body as AccountingMarginResponse;
      }
    }
    Promise.all(Array.from({ length: Math.min(2, selected.length) }, () => worker()))
      .then(() => { if (!cancelled) setState({ key, sources: results, error: null }); })
      .catch((reason: unknown) => { if (!cancelled) { cancelled = true; setState({ key, sources: null,
        error: reason instanceof Error ? reason.message : 'No se pudo cargar el margen contable.' }); } });
    return () => { cancelled = true; };
  }, [brandsKey, className, year, key, attempt]);
  const current = state?.key === key ? state : null;
  if (current?.error) return <tr><td colSpan={16} role="alert">No se pudo cargar el margen contable {year}: {current.error}{' '}
    <button type="button" onClick={() => setAttempt(value => value + 1)}>Reintentar</button></td></tr>;
  if (!current?.sources) return <tr><td colSpan={16} role="status">Cargando margen contable {year} de las marcas seleccionadas...</td></tr>;
  const calendar = brands.map(brand => snapshots[brand].comparisons?.[year] ?? []);
  const effective = current.sources.map((source, index) => withRoyaltyOverrides(source, calendar[index], snapshots[brands[index]].royaltyOverrides ?? {}));
  const months = Array.from({ length: 12 }, (_, index) => index + 1);
  const sales = months.map(month => ({ month, value: calendar.reduce((sum, rows) => {
    const amount = rows.find(row => row.month === month)?.sales;
    return sum + (typeof amount === 'number' && Number.isFinite(amount) ? amount : 0);
  }, 0) }));
  const aggregate: AccountingMarginResponse = { ...current.sources[0], brand: 'MARCAS SELECCIONADAS', months: months.map(month => {
    const points = effective.map(source => source?.months.find(item => item.month === month));
    return { month, value: points.reduce<number>((sum, point) => sum + (typeof point?.value === 'number' && Number.isFinite(point.value) ? point.value : 0), 0),
      records: points.reduce((sum, point) => sum + (point?.records ?? 0), 0) };
  }) };
  const row = accountingMarginRow(aggregate, year, months, sales, true)!;
  return <MonthlyPlanningReferenceRow row={{ ...row, id: `${year}-accounting-margin`, label: String(year), months,
    attributes: { 'data-history-indicator': 'accounting-margin', 'data-history-year': year },
    description: 'Margen contable consolidado: suma de importes dividida por ventas; los importes faltantes se consideran cero.',
    cells: row.cells.map(cell => ({ ...cell, value: cell.value ?? 0 })),
    periodCells: row.periodCells && Object.fromEntries(Object.entries(row.periodCells).map(([period, cell]) => [period, { ...cell, value: cell.value ?? 0 }])),
  }} />;
}
