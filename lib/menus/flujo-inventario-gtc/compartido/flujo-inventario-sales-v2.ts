import type { ToolboxSalesResponse, ToolboxSalesFilters, ToolboxSalesScenario, ToolboxSalesBreakdown, SourcedSalesValues } from './flujo-inventario-sales';
export const V2_MONTHLY_POLICY = 'real-forecast-2026' as const;
const TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_CONSOLIDADA_TOOLBOX_CL';
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const count = (n: unknown): n is number => finite(n) && Number.isInteger(n) && n >= 0;
const execution = (s: string | null | undefined) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const margin = (sales: number, cost: number) => sales === 0 ? null : finite((sales - cost) / sales * 100) ? (sales - cost) / sales * 100 : null;
export interface V2CommercialMonth {
    month: number;
    year: 2026;
    sales: number | null;
    cost: number | null;
    margin: number | null;
    scenario: '2026E' | '2026FR' | null;
    origin: 'REAL' | 'FORECAST' | null;
    executionDate: string | null;
    revision: string | null;
    status: 'available' | 'pending';
    coverage: 'technical-presence-only' | 'unavailable';
    records: number;
    reason: string;
    provenance: string;
}
function contextError(source: ToolboxSalesResponse | null, expected: ToolboxSalesFilters): string | null {
    if (!source || expected.year !== 2026 || source.year !== 2026 || source.brand !== expected.brand || source.className !== expected.className || source.source !== 'bigquery' || source.table !== TABLE)
        return 'Fuente comercial incompatible con Marca/Clase/2026.';
    if (source.selectionPolicy !== V2_MONTHLY_POLICY)
        return 'Falta el contrato explícito de selección mensual V2/2026.';
    try {
        if (!source.cacheVersion || typeof JSON.parse(source.cacheVersion).toolbox !== 'string' || !JSON.parse(source.cacheVersion).toolbox)
            throw Error();
    }
    catch {
        return 'Revisión de la fuente Toolbox no verificable.';
    }
    for (const key of ['2026E', '2026FR'])
        if (source.scenarios.filter(s => s.scenario === key).length > 1)
            return 'Escenario duplicado: ' + key + '.';
    const [e, f] = ['2026E', '2026FR'].map(key => source.scenarios.find(s => s.scenario === key));
    if (e && f && execution(e.executionDate) && execution(f.executionDate) && e.executionDate !== f.executionDate)
        return 'E y FR pertenecen a ejecuciones distintas; falta un corte compatible.';
    return null;
}
function candidate(scenario: ToolboxSalesScenario | undefined, month: number, real: boolean) {
    const label = real ? '2026E / REAL' : '2026FR / FORECAST';
    if (!scenario || !execution(scenario.executionDate))
        return { reason: label + ': escenario o ejecución no verificable.' };
    const matches = scenario.months.filter(m => m.month === month), p = matches[0];
    if (matches.length !== 1 || !p || !count(p.records) || !count(p.realRecords) || !count(p.salesRecords) || !count(p.nullRecords))
        return { reason: label + ': período duplicado o controles incompletos.' };
    if (!Array.isArray(p.origins))
        return { reason: label + ': origen mensual no comprobado.' };
    if (real ? (p.realRecords === 0 || p.salesRecords !== p.realRecords || p.records < p.realRecords || !p.origins.includes('REAL'))
        : (p.records === 0 || p.salesRecords !== p.records || p.realRecords !== 0 || p.origins.length !== 1 || p.origins[0] !== 'FORECAST'))
        return { reason: label + ': sin registros elegibles del origen requerido.' };
    const expense = real ? p.realCost : p.cost;
    if (p.nullRecords !== 0 || (!real && (!count(p.nullCostRecords) || p.nullCostRecords !== 0)) || !finite(p.sales) || !finite(expense))
        return { reason: label + ': pareja de venta y costo incompleta o inválida.' };
    return { point: p, sales: p.sales, cost: expense === 0 ? 0 : -expense, reason: '' };
}
/** V2/2026 only: one monthly decision owns both monetary components. No calendar cutoff. */
export function selectV2CommercialMonths(source: ToolboxSalesResponse | null, expected: ToolboxSalesFilters): V2CommercialMonth[] {
    const invalid = contextError(source, expected);
    return Array.from({ length: 12 }, (_, i) => {
        const month = i + 1, base = { month, year: 2026 as const, revision: source?.cacheVersion ?? null };
        const e = source?.scenarios.find(s => s.scenario === '2026E'), f = source?.scenarios.find(s => s.scenario === '2026FR');
        const real = candidate(e, month, true), forecast = candidate(f, month, false), chosen = !invalid && real.point ? real : !invalid && forecast.point ? forecast : null;
        if (!chosen?.point) {
            const reason = invalid ?? real.reason + ' ' + forecast.reason;
            return { ...base, sales: null, cost: null, margin: null, scenario: null, origin: null, executionDate: null, status: 'pending' as const, coverage: 'unavailable' as const, records: 0, reason, provenance: 'Selección mensual V2/2026 pendiente: ' + reason };
        }
        const isReal = chosen === real, scenario = isReal ? '2026E' as const : '2026FR' as const, origin = isReal ? 'REAL' as const : 'FORECAST' as const, executionDate = (isReal ? e : f)!.executionDate!;
        const sale = chosen.sales!, cost = chosen.cost!, ratio = margin(sale, cost), reason = (isReal ? 'Prioridad REAL utilizable. ' : 'REAL no utilizable: ' + real.reason + ' Se utiliza FORECAST. ') + (ratio === null ? 'Margen no calculable; la pareja monetaria se conserva. ' : '');
        return { ...base, sales: sale, cost, margin: ratio, scenario, origin, executionDate, status: 'available' as const, coverage: 'technical-presence-only' as const, records: isReal ? chosen.point.realRecords : chosen.point.records, reason,
            provenance: 'Selección mensual V2/2026 · ANO_2 ' + scenario + ' · ORIGEN_DATO ' + origin + ' · ' + month + '/2026 · Ejecución ' + executionDate + ' · Revisión ' + source!.cacheVersion + '. ' + reason + 'Integridad técnica de los registros publicados; no certifica cierre financiero ni carga operacional completa.' };
    });
}
export function v2CommercialValues(source: ToolboxSalesResponse | null, expected: ToolboxSalesFilters) {
    const months = selectV2CommercialMonths(source, expected);
    const values = (field: 'sales' | 'cost' | 'margin'): SourcedSalesValues => Object.fromEntries(months.map(m => ['2026-' + m.month, { value: m[field], origin: m.provenance + (field === 'margin' ? ' Margen = (venta − costo) / venta × 100.' : '') }]));
    return { months, sales: values('sales'), costs: values('cost'), margins: values('margin') };
}
const same = (a: number, b: number, n: number) => Math.abs(a - b) <= Math.max(1, Math.abs(a), Math.abs(b)) * Number.EPSILON * (n + 2) * 8;
/** Children follow the parent's exact scenario/cut; no alternate-scenario fallback or statistical allocation. */
export function v2CommercialBusinessValues(source: ToolboxSalesResponse, detail: ToolboxSalesResponse | null) {
    const months = selectV2CommercialMonths(source, source), states: Record<string, {
        available: boolean;
        reason: string;
    }> = {};
    const names = [...new Set(months.flatMap(m => m.scenario ? detail?.scenarios.find(s => s.scenario === m.scenario)?.businessDetails.filter(g => { const p = g.months.find(p => p.month === m.month); return (m.origin === 'REAL' ? p?.realRecords : p?.records) ?? 0; }).map(g => g.name) ?? [] : []))];
    const sales: ToolboxSalesBreakdown[] = names.map(businessDetail => ({ businessDetail, months: {} })), costs: ToolboxSalesBreakdown[] = names.map(businessDetail => ({ businessDetail, months: {} }));
    for (const parent of months) {
        const key = '2026-' + parent.month, scenario = detail?.scenarios.find(s => s.scenario === parent.scenario), real = parent.origin === 'REAL';
        let reason = parent.status !== 'available' ? parent.reason : !detail ? 'Detalle del origen seleccionado no disponible.' : contextError(detail, source) ?? (detail.cacheVersion !== source.cacheVersion ? 'El detalle pertenece a otra revisión.' : scenario?.executionDate !== parent.executionDate ? 'El detalle pertenece a otra ejecución.' : '');
        const own = scenario?.businessDetails ?? [], parts: Array<{
            name: string | null;
            sales: number;
            cost: number;
            records: number;
        }> = [];
        if (!reason) {
            const total = selectV2CommercialMonths(detail!, source).find(m => m.month === parent.month)!;
            if (total.scenario !== parent.scenario || total.records !== parent.records || !finite(total.sales) || !finite(total.cost)
                || !same(total.sales, parent.sales!, own.length) || !same(total.cost, parent.cost!, own.length))
                reason = 'El total del detalle no corresponde a la pareja mensual seleccionada.';
            if (new Set(own.map(g => g.name)).size !== own.length)
                reason = 'Negocios duplicados en la fuente de detalle.';
            for (const g of own) {
                const point = g.months.filter(p => p.month === parent.month);
                if (point.length !== 1) {
                    reason = 'Mes de Negocio ausente o duplicado.';
                    break;
                }
                const p = point[0], eligible = real ? p.realRecords : p.records;
                // A zero child is justified only by zero eligible records AND the exhaustive reconciliation below.
                if (eligible === 0 && p.salesRecords === 0 && p.nullRecords === 0) {
                    parts.push({ name: g.name, sales: 0, cost: 0, records: 0 });
                    continue;
                }
                const c = candidate({ ...scenario!, months: point }, parent.month, real);
                if (!c.point) {
                    reason = 'Detalle por Negocio incompleto: ' + c.reason;
                    break;
                }
                parts.push({ name: g.name, sales: c.sales!, cost: c.cost!, records: eligible });
            }
            if (!reason && (parts.reduce((n, p) => n + p.records, 0) !== parent.records || !same(parts.reduce((n, p) => n + p.sales, 0), parent.sales!, parts.length) || !same(parts.reduce((n, p) => n + p.cost, 0), parent.cost!, parts.length)))
                reason = 'El desglose no concilia con la venta, costo y registros del total seleccionado.';
        }
        states[key] = { available: !reason, reason: reason || 'Agrupación exhaustiva conciliada con el mismo origen y revisión; no certifica cierre operacional.' };
        for (let i = 0; i < names.length; i++) {
            const p = parts.find(p => p.name === names[i]);
            // A business absent from this scenario contributes zero only after the complete detail has reconciled.
            const origin = parent.provenance + ' Negocio: ' + (names[i] ?? 'Sin negocio informado') + '. ' + states[key].reason;
            sales[i].months[key] = { value: reason ? null : p?.sales ?? 0, origin };
            costs[i].months[key] = { value: reason ? null : p?.cost ?? 0, origin };
        }
    }
    return { sales, costs, states };
}
