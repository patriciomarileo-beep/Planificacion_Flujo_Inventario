import type { ReceiptScenarioAnchor } from './intermediate-receipt-anchor';
import { distributeIntermediateReceipts, selectedIntermediateReceipts } from './intermediate-receipt-distribution';
import type { IndependentReceiptBasis, ProjectedReceipts } from './intermediate-receipt-distribution';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { MonthlyGridRow, MonthlyValueCell } from './monthly-planning-grid';
import { calculateAnnual, calculateSemester } from './semester-totals';
const cache = new Map<string, ProjectedReceipts>();
export function jointProjectedReceipts(s: ObservedPlanningSnapshot, a: ReceiptScenarioAnchor | null, basis: IndependentReceiptBasis | null = null) {
    const key = JSON.stringify([s.brand, s.className, s.year, s.revision, a?.id, basis]);
    const held = cache.get(key);
    if (held)
        return held;
    const result = distributeIntermediateReceipts(s, a, basis);
    if (cache.size >= 20)
        cache.delete(cache.keys().next().value!);
    cache.set(key, result);
    return result;
}
/** Only the receipt row changes. Future openings/adjustments/closings/DF remain untouched. */
export function connectIntermediateReceiptRows(rows: MonthlyGridRow[], scope: GtcHistoryFilters, d: ProjectedReceipts | null): MonthlyGridRow[] {
    if (!d || scope.year !== 2026 || scope.collection !== '__GTC_ALL__')
        return rows;
    return rows.map(row => {
        if (row.id !== 'receipts')
            return row;
        const cells = row.cells.map((c, i) => {
            const selected = selectedIntermediateReceipts(d, scope, i + 1);
            if (!selected || selected.month.status === 'observed')
                return c;
            const m = selected.month, valid = selected.value !== null;
            return { kind: 'value', context: 'segment', value: selected.value, unit: 'money', emptyLabel: '—', focusable: true,
                availability: valid ? selected.partial ? 'partial' : 'provisional' : 'not-connected', warning: valid && selected.partial ? 'Subtotal parcial' : undefined,
                provenance: m.origin + ' ' + selected.reason + ' Total planificado Marca/Clase: ' + (m.total ?? 'no disponible') + ' MM CLP; asignado ' + (m.assigned ?? 'no verificable')
                    + '; no asignado ' + (m.unassigned ?? 'no verificable') + '. No se genera stock, ajuste ni Días Financieros futuros.' } satisfies MonthlyValueCell;
        });
        const periodCells = { ...row.periodCells };
        for (const period of [2, 'year'] as const) {
            const spec = { rule: 'sum' as const, values: cells.map((c, i) => ({ month: i + 1, value: c.kind === 'value' ? c.value ?? null : null })) };
            const result = period === 'year' ? calculateAnnual(spec) : calculateSemester(spec, period);
            const partial = cells.slice(period === 2 ? 6 : 0).some(c => c.kind === 'value' && (c.availability === 'partial' || c.value === null));
            periodCells[period] = { kind: 'value', context: 'segment', value: result.value, unit: 'money', emptyLabel: result.status === 'partial' ? 'Parcial' : '—', focusable: true,
                availability: partial ? 'partial' : 'provisional', warning: partial && result.value !== null ? 'Subtotal parcial' : undefined,
                provenance: result.description + ' Ingresos estimados del escenario. No se confunden meses sin referencia GT con ceros. ' + d.revision };
        }
        return { ...row, cells, periodCells };
    });
}
