import type { InventoryReceiptsResponse } from '@/lib/menus/flujo-inventario/compartido/inventory-receipts';
import type { MonthlyReferenceRow } from '../planificacion/monthly-planning-grid';
import { receiptCollectionName } from './receipt-collection-name';

/** Reference amounts from the source table, independent of manual forecast edits. */
export function receiptCollectionRows(responses: readonly InventoryReceiptsResponse[], year: number, months: readonly number[]): MonthlyReferenceRow[] {
  const names = [...new Set(responses.flatMap(response => (response.collections ?? [])
    .filter(group => group.months.some(point => point.year === year && point.value !== null))
    .map(group => receiptCollectionName(group.collection))))];
  names.sort((a, b) => (a ?? '').localeCompare(b ?? '', 'es-CL'));
  return names.flatMap<MonthlyReferenceRow>(collection => {
    const label = collection ?? 'Sin colección';
    const series = months.map(month => {
      const points = responses.flatMap(response => (response.collections ?? [])
        .filter(group => receiptCollectionName(group.collection) === collection)
        .flatMap(group => group.months.filter(point => point.year === year && point.month === month)));
      const values = points.map(point => point.value).filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
      const sources = [...new Set(points.flatMap(point => point.sources ?? []))];
      return { month, value: values.length ? values.reduce((sum, value) => sum + value, 0) : null, sources };
    });
    if (!series.some(point => point.value !== null && point.value !== 0)) return [];
    return [{
      id: JSON.stringify(['receipt-collection', collection]), label, hierarchy: true, months: [...months],
      description: 'Ingresos por colección desde Plan Flujo Inventario o Reporte Acumulativo. Referencia de solo lectura; el plan guardado puede diferir.',
      note: 'Fuente BigQuery', semester: { rule: 'sum', values: series },
      cells: series.map(point => ({ kind: 'value', value: point.value, unit: 'money', showEmptyLabel: true, emptyLabel: '—',
        provenance: `Colección ${label}: ${point.sources.length ? point.sources.join(' + ') : 'sin datos de origen'}; MM CLP, sin redondeo previo. Solo lectura.` })),
    }];
  });
}
