import type { GtcHistoryFilters } from './gtc-history-model';
import type { MonthlyGridRow, MonthlyValueCell } from './monthly-planning-grid';
import type { JointCommercialDistribution } from './intermediate-commercial-distribution';
import { selectedIntermediateCommercial } from './intermediate-commercial-distribution';
import { calculateAnnual, calculateSemester } from './semester-totals';
import type { SemesterRule } from './semester-totals';
export interface IntermediateCommercialPresentation {
    distribution: JointCommercialDistribution | null;
    loading: boolean;
    error: string | null;
}
/** Applied AFTER observed-inventory presentation; projections never enter the observed YTD or stock engine. */
export function connectIntermediateCommercialRows(rows: MonthlyGridRow[], scope: GtcHistoryFilters, p?: IntermediateCommercialPresentation): MonthlyGridRow[] {
    if (!p || scope.year !== 2026)
        return rows;
    const targets = new Set(p.distribution?.months.filter(m => m.mode !== 'observed').map(m => m.month) ?? []);
    if (!targets.size)
        return rows;
    const fields = ['sales', 'cost', 'margin'];
    const changed = rows.map(row => {
        if (!fields.includes(row.id))
            return row;
        const cells = row.cells.map((c, i) => {
            if (!targets.has(i + 1))
                return c;
            const selected = p.distribution ? selectedIntermediateCommercial(p.distribution, scope, i + 1) : null;
            if (!selected)
                return c;
            const m = selected.month;
            const value = row.id === 'sales' ? selected.sales : row.id === 'cost' ? selected.cost : selected.sales !== null && selected.sales !== 0 && selected.cost !== null ? (selected.sales - selected.cost) / selected.sales * 100 : null;
            const usable = m.mode === 'estimated' && value !== null && Number.isFinite(value);
            return { kind: 'value', context: 'segment', value: usable ? value : null, unit: row.id === 'margin' ? 'margin' : 'money', emptyLabel: '—', focusable: true,
                availability: usable ? selected.partial ? 'partial' : 'provisional' : 'not-connected',
                provenance: usable ? selected.description + (row.id === 'margin' ? ' Margen = (venta − costo) / venta × 100.' : '')
                    : 'Estimación comercial no disponible. ' + (selected.selected.some(g => g.evidence) ? selected.description : m.reason) + ' ' + (p.error ?? '') + ' Sin referencia no se asigna cero.',
                warning: usable && selected.partial ? 'Subtotal parcial · Tipos sin referencia' : undefined } satisfies MonthlyValueCell;
        });
        const hasEstimate = cells.some((c, i) => targets.has(i + 1) && c.kind === 'value' && c.value !== null);
        return { ...row, cells, label: hasEstimate ? row.id === 'sales' ? 'Venta neta · observada y estimada' : row.id === 'cost' ? 'Salidas a costo · observadas y estimadas' : 'Margen comercial (%)' : row.label,
            unit: hasEstimate ? row.id === 'margin' ? 'Observado / Estimado · %' : 'Observado / Estimado · MM CLP' : row.unit,
            breakdownNote: hasEstimate ? 'Por negocio conserva únicamente el detalle comercial observado. No hay reparto GT/Negocio proyectado conciliado.' : row.breakdownNote };
    });
    const series = (id: string) => changed.find(r => r.id === id)!.cells.map((c, i) => ({ month: i + 1, value: c.kind === 'value' ? c.value ?? null : null }));
    return changed.map(row => {
        if (!fields.includes(row.id))
            return row;
        const periodCells = { ...row.periodCells };
        for (const period of [1, 2, 'year'] as const) {
            const monthIds = Array.from({ length: period === 'year' ? 12 : 6 }, (_, i) => i + 1 + (period === 2 ? 6 : 0));
            if (!monthIds.some(m => targets.has(m)))
                continue;
            const spec: SemesterRule = row.id === 'margin' ? { rule: 'margin', sales: series('sales'), cost: series('cost') } : { rule: 'sum', values: series(row.id) };
            const result = period === 'year' ? calculateAnnual(spec) : calculateSemester(spec, period);
            const partial = monthIds.some(m => row.cells[m - 1].kind === 'value' && (row.cells[m - 1] as MonthlyValueCell).availability === 'partial');
            periodCells[period] = { kind: 'value', context: 'segment', value: result.value, unit: row.id === 'margin' ? 'margin' : 'money',
                availability: partial ? 'partial' : result.status === 'available' ? 'provisional' : result.status === 'partial' ? 'partial' : 'not-connected',
                emptyLabel: result.status === 'partial' ? 'Parcial' : '—', focusable: true, warning: partial ? 'Subtotal parcial · Tipos sin referencia' : undefined,
                provenance: 'Acumulado de importes observados y estimados; margen calculado sobre venta y costo acumulados. ' + result.description
                    + (partial ? ' Incluye subtotales parciales: no representa todos los Tipos.' : '') + ' ' + (p.distribution?.revision ?? '') };
        }
        return { ...row, periodCells };
    });
}
