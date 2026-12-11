import { recoverCommercialWeights } from './intermediate-commercial-coverage';
import type { CommercialGroupEvidence } from './intermediate-commercial-coverage';
import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { selectV2CommercialMonths } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2';
import type { ToolboxSalesResponse } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import { allocationWarnings } from './gtc-allocation-model';
import { inventoryApportion, inventoryUnits, inventoryMoney, quantizeInventorySource } from './inventory-distribution-money';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import type { SegmentCommercial } from './segment-reconstruction-2026';
import type { GtcHistoryFilters } from './gtc-history-model';
export const INTERMEDIATE_COMMERCIAL_METHOD = 'monthly-joint-sales-cost-v1';
export const HYBRID_MONTHLY_REAL_POLICY = 'hybrid-monthly-aggregate-real-estimated-gt-v1';
export interface HybridAggregateActual {
    method: typeof HYBRID_MONTHLY_REAL_POLICY; month: number; scenario: '2026E';
    table: string; revision: string; executionDate: string; records: number; sales: number; cost: number;
}
export interface HybridMonthlyActuals { model: 'hybrid'; snapshotRevision: string; months: HybridAggregateActual[] }
export const OCTOBER_AGGREGATE_REAL_POLICY = 'october-aggregate-real-estimated-gt-v1';
export interface EstimatedAggregateActual {
    method: typeof OCTOBER_AGGREGATE_REAL_POLICY; month: 10; scenario: '2026E';
    table: string; revision: string; executionDate: string; records: number; sales: number; cost: number;
}
export interface CommercialReference {
    table: string;
    version: string;
    scope: 'all-collections-all-gt';
    rows: SegmentCommercial[];
    // Independent source-population controls, not certification of operational closure.
    auditedPeriods: Array<{
        year: number;
        month: number;
        state: 'passed' | 'failed' | 'unavailable';
    }>;
}
export interface JointCommercialAllocation {
    id: string;
    gender: string | null;
    type: string | null;
    sales: string | null;
    cost: string | null;
    salesShare: number | null;
    costShare: number | null;
    evidence?: CommercialGroupEvidence;
    /** Optional explicit proof; an absent row or projected zero alone is not certification. */
    costEvidence?: { kind: 'certified-zero'; revision: string; reference: string };
}
export interface JointCommercialMonth {
    month: number;
    mode: 'observed' | 'estimated' | 'unavailable';
    status: 'available' | 'partial' | 'pending';
    sales: string | null;
    cost: string | null;
    unassignedSales: string | null;
    unassignedCost: string | null;
    originalSales: number | null;
    originalCost: number | null;
    quantization: string;
    referenceYear: number | null;
    scenario: string | null;
    origin: string | null;
    provenance: string;
    reason: string;
    allocations: JointCommercialAllocation[];
}
export interface JointCommercialDistribution {
    brand: string;
    className: string;
    year: 2026;
    revision: string;
    projection?: { cutoffMonth: 9; policy: string; aggregateActual?: EstimatedAggregateActual; hybridActuals?: HybridMonthlyActuals; receiptCommercialReference?: JointCommercialDistribution };
    months: JointCommercialMonth[];
}
const id = (gender: string | null, type: string | null) => JSON.stringify([gender, type]);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const q = (v: number) => inventoryUnits(quantizeInventorySource(v, 9).value, 9);
const sum = (a: bigint[]) => a.reduce((n, v) => n + v, 0n);
const amount = (v: bigint) => inventoryMoney(v, 9);
const TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_TBX_VENTA_TRX_INV_ERP_CL';
function referenceFrame(s: ObservedPlanningSnapshot, month: number, year: number) {
    const ref = s.commercialReference;
    if (!ref || !Array.isArray(ref.rows) || !Array.isArray(ref.auditedPeriods) || ref.table !== TABLE || ref.table !== s.sources.commercial.table || ref.version !== s.sources.commercial.version || ref.scope !== 'all-collections-all-gt')
        return { reason: 'Falta la composición histórica del mismo corte comercial.' };
    if (allocationWarnings(year, month).length)
        return { reason: year + '/' + month + ': período excluido por la validación de calidad vigente.' };
    if (!ref.auditedPeriods.some(p => p.year === year && p.month === month && p.state === 'passed'))
        return { reason: year + '/' + month + ': sin control de extracción histórico compatible.' };
    const raw = ref.rows.filter(r => r.year === year && r.month === month);
    if (!raw.length)
        return { reason: year + '/' + month + ': sin movimientos homólogos.' };
    const keys = raw.map(r => JSON.stringify([r.collection, r.gender, r.type]));
    if (new Set(keys).size !== keys.length || raw.some(r => !r.gender || !r.type || !Number.isInteger(r.records) || r.records <= 0
        || r.invalidSales !== 0 || r.invalidCost !== 0 || !finite(r.sales) || !finite(r.cost)))
        return { reason: year + '/' + month + ': clasificación, importes o registros históricos incompletos.' };
    const groups = new Map<string, {
        id: string;
        gender: string;
        type: string;
        sales: bigint;
        cost: bigint;
    }>();
    for (const r of raw) {
        const key = id(r.gender, r.type), g = groups.get(key) ?? { id: key, gender: r.gender!, type: r.type!, sales: 0n, cost: 0n };
        g.sales += q(r.sales!);
        g.cost += q(r.cost!);
        groups.set(key, g);
    }
    const rows = [...groups.values()].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    // Returns stay in their group net. Reject a negative group; never clip it or remove its denominator.
    if (rows.some(g => g.sales < 0n || g.cost < 0n) || sum(rows.map(g => g.sales)) <= 0n || sum(rows.map(g => g.cost)) <= 0n)
        return { reason: year + '/' + month + ': composición conjunta negativa o denominador no positivo; no se recorta.' };
    return { rows, reason: '' };
}
/** Commercial estimates only. No stock, receipts, adjustments or financial-days calculations. */
export interface CommercialProjectionDecision {
    month: number; sales: number | null; cost: number | null; status: 'available' | 'pending';
    scenario: string | null; origin: string | null; provenance: string; reason: string;
}
export interface CommercialProjectionPolicy { cutoffMonth: 9; revision: string; decisions: CommercialProjectionDecision[]; recoverCoverage?: boolean; aggregateActual?: EstimatedAggregateActual; hybridActuals?: HybridMonthlyActuals; receiptCommercialReference?: JointCommercialDistribution }
/** A Hybrid proof is bound to its own effective snapshot, context and commercial policy. */
export function compatibleHybridCommercialProjection(c: JointCommercialDistribution): boolean {
    try {
        const h = c.projection?.hybridActuals, r = JSON.parse(c.revision) as unknown[];
        return !!h && h.model === 'hybrid' && c.year === 2026 && c.projection?.cutoffMonth === 9
            && ['hybrid-current-direct-receipts-v1', 'hybrid-current-direct-stocks-v1'].includes(String(JSON.parse(h.snapshotRevision)[0]))
            && r[0] === INTERMEDIATE_COMMERCIAL_METHOD && r[1] === c.brand && r[2] === c.className && r[3] === c.year
            && r[4] === h.snapshotRevision && r.at(-1) === c.projection.policy
            && c.projection.policy.endsWith(':' + HYBRID_MONTHLY_REAL_POLICY);
    } catch { return false; }
}
/** REAL stays estimated at GT: the legacy October proof or a source-bound Hybrid monthly proof is required. */
export function compatibleEstimatedAggregateActual(c: JointCommercialDistribution, m: JointCommercialMonth): boolean {
    const hybrid = c.projection?.hybridActuals;
    if (hybrid) {
        try {
            const revision = JSON.parse(c.revision) as unknown[];
            const scenarios = revision[6] as Array<[string, string]>, matches = hybrid.months.filter(a => a.month === m.month), a = matches[0];
            return compatibleHybridCommercialProjection(c)
                && new Set(hybrid.months.map(a => a.month)).size === hybrid.months.length && matches.length === 1
                && a.method === HYBRID_MONTHLY_REAL_POLICY && Number.isInteger(a.month) && a.month > c.projection!.cutoffMonth && a.month <= 12
                && m.mode === 'estimated' && m.origin === 'REAL' && m.scenario === '2026E' && a.scenario === m.scenario
                && a.table === 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_CONSOLIDADA_TOOLBOX_CL'
                && revision[5] === a.revision && typeof JSON.parse(a.revision).toolbox === 'string' && !!JSON.parse(a.revision).toolbox
                && /^\d{4}-\d{2}-\d{2}$/.test(a.executionDate) && Number.isFinite(Date.parse(a.executionDate))
                && scenarios.filter(r => r[0] === '2026E' && r[1] === a.executionDate).length === 1
                && scenarios.filter(r => r[0] === '2026FR').every(r => r[1] === a.executionDate)
                && Number.isSafeInteger(a.records) && a.records > 0 && finite(a.sales) && finite(a.cost) && a.sales >= 0 && a.cost >= 0
                && m.originalSales === a.sales && m.originalCost === a.cost
                && m.sales !== null && m.cost !== null && inventoryUnits(m.sales, 9) === q(a.sales) && inventoryUnits(m.cost, 9) === q(a.cost);
        } catch { return false; }
    }
    const a = c.projection?.aggregateActual;
    try {
        const revision = JSON.parse(c.revision) as unknown[];
        const scenarios = revision[6] as Array<[string, string]>;
        return !!a && c.year === 2026 && c.projection?.cutoffMonth === 9
            && c.projection.policy.endsWith(':' + OCTOBER_AGGREGATE_REAL_POLICY)
            && revision.at(-1) === c.projection.policy && revision[5] === a.revision
            && a.method === OCTOBER_AGGREGATE_REAL_POLICY && a.month === 10 && m.month === 10
            && m.mode === 'estimated' && m.origin === 'REAL' && m.scenario === '2026E' && a.scenario === m.scenario
            && a.table === 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_CONSOLIDADA_TOOLBOX_CL'
            && typeof JSON.parse(a.revision).toolbox === 'string' && !!JSON.parse(a.revision).toolbox
            && /^\d{4}-\d{2}-\d{2}$/.test(a.executionDate) && Number.isFinite(Date.parse(a.executionDate))
            && scenarios.filter(r => r[0] === '2026E' && r[1] === a.executionDate).length === 1
            && Number.isSafeInteger(a.records) && a.records > 0
            && finite(a.sales) && finite(a.cost) && a.sales >= 0 && a.cost >= 0
            && m.originalSales === a.sales && m.originalCost === a.cost
            && m.sales !== null && m.cost !== null && inventoryUnits(m.sales, 9) === q(a.sales) && inventoryUnits(m.cost, 9) === q(a.cost);
    } catch { return false; }
}
/** Same joint reference policy as the allocator; no isolated segment fallback. */
export function selectIntermediateCommercialReference(s: ObservedPlanningSnapshot, month: number) {
    const a = referenceFrame(s, month, 2025), b = referenceFrame(s, month, 2024);
    const missingOlder = !!a.rows && !!b.rows && b.rows.some(g => (g.sales > 0n || g.cost > 0n) && !a.rows!.some(p => p.id === g.id));
    const chosen = a.rows && !missingOlder ? a : b;
    return { ...chosen, a, b, chosen, missingOlder, year: chosen === a ? 2025 : 2024, reason: [a.reason, b.reason].filter(Boolean).join(' ') };
}
export function distributeIntermediateCommercial(s: ObservedPlanningSnapshot, t: ToolboxSalesResponse, projection?: CommercialProjectionPolicy): JointCommercialDistribution {
    const decisions = projection?.decisions ?? selectV2CommercialMonths(t, { brand: s.brand, className: s.className, year: s.year });
    const revision = JSON.stringify([INTERMEDIATE_COMMERCIAL_METHOD, s.brand, s.className, s.year, s.revision, t.cacheVersion, t.scenarios.map(x => [x.scenario, x.executionDate]), ...(projection ? [projection.revision] : [])]);
    const universe = new Map<string, {
        id: string;
        gender: string | null;
        type: string | null;
    }>();
    for (const g of s.study.input.composition.groups)
        universe.set(id(g.gender, g.type), { id: id(g.gender, g.type), gender: g.gender, type: g.type });
    for (const r of [...s.commercial.filter(r => !projection || r.month <= projection.cutoffMonth), ...(s.commercialReference?.rows ?? [])])
        if (r.gender && r.type)
            universe.set(id(r.gender, r.type), { id: id(r.gender, r.type), gender: r.gender, type: r.type });
    const blank = () => [...universe.values()].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0).map(g => ({ ...g, sales: null, cost: null, salesShare: null, costShare: null }));
    const months = decisions.map(d => {
        const base: JointCommercialMonth = { month: d.month, mode: 'unavailable', status: 'pending', sales: null, cost: null, unassignedSales: null, unassignedCost: null,
            originalSales: d.sales, originalCost: d.cost, quantization: '', referenceYear: null, scenario: d.scenario, origin: d.origin, provenance: d.provenance, reason: '', allocations: blank() };
        // Any published detail prevents replacing or completing observed GT with statistical amounts.
        if ((!projection || d.month <= projection.cutoffMonth) && (s.commercial.some(r => r.year === s.year && r.month === d.month) || s.study.input.months.some(m => m.month === d.month)))
            return { ...base, mode: 'observed' as const, reason: 'Se conservan los movimientos GT registrados y su cobertura; no se sustituye ni completa un mes observado con distribución.' };
        if (s.year !== 2026 || t.brand !== s.brand || t.className !== s.className || d.status !== 'available' || !finite(d.sales) || !finite(d.cost) || d.sales < 0 || d.cost < 0)
            return { ...base, reason: finite(d.sales) && finite(d.cost) && (d.sales < 0 || d.cost < 0) ? 'Agregado comercial negativo; no se genera una distribución no negativa artificial.' : d.reason || 'Pareja comercial agregada incompatible.' };
        const qs = quantizeInventorySource(d.sales, 9), qc = quantizeInventorySource(d.cost, 9), sales = inventoryUnits(qs.value, 9), cost = inventoryUnits(qc.value, 9);
        const { a, b, chosen, missingOlder, year: referenceYear } = selectIntermediateCommercialReference(s, d.month);
        if (!chosen.rows)
            return { ...base, sales: qs.value, cost: qc.value, unassignedSales: qs.value, unassignedCost: qc.value,
                reason: [a.reason, b.reason].join(' ') + ' No hay composición conjunta elegible; agregado sin asignar.' };
        const recovery = projection?.recoverCoverage ? recoverCommercialWeights(s, d.month, chosen.rows, referenceYear,
            [{ year: 2024, rows: b.rows }, { year: 2025, rows: a.rows }]) : null;
        let source = recovery?.weights ?? chosen.rows;
        let allocatedSales = inventoryApportion(sales, source.map(g => ({ id: g.id, cost: g.sales })));
        let allocatedCost = inventoryApportion(cost, source.map(g => ({ id: g.id, cost: g.cost })));
        if (recovery) {
            const original = new Set(chosen.rows.map(g => g.id));
            // Reject both components of a new estimate if its margin is not compatible with this aggregate.
            // Never clip costs or keep a sale without its paired cost. Removing candidates renormalizes the whole pool.
            while (true) {
                const rejected = source.filter((g, i) => !original.has(g.id)
                    && (allocatedSales[i] <= 0n || allocatedCost[i] <= 0n || allocatedCost[i] > allocatedSales[i]));
                if (!rejected.length) break;
                for (const g of rejected) recovery.evidence.set(g.id, { level: 'D', confidence: 'insufficient',
                    description: 'La estimación de venta y costo no produce un margen razonable bajo la pareja agregada del escenario. Se rechaza completa, sin recortar ni inventar un costo.' });
                source = source.filter(g => !rejected.some(r => r.id === g.id));
                allocatedSales = inventoryApportion(sales, source.map(g => ({ id: g.id, cost: g.sales })));
                allocatedCost = inventoryApportion(cost, source.map(g => ({ id: g.id, cost: g.cost })));
            }
        }
        const salesDen = sum(source.map(g => g.sales)), costDen = sum(source.map(g => g.cost));
        const allocations = base.allocations.map(g => {
            const i = source.findIndex(p => p.id === g.id), evidence = recovery?.evidence.get(g.id);
            return i < 0 ? { ...g, ...(evidence ? { evidence } : {}) } : { ...g,
                sales: amount(allocatedSales[i]), cost: amount(allocatedCost[i]), salesShare: Number(source[i].sales) / Number(salesDen), costShare: Number(source[i].cost) / Number(costDen),
                ...(evidence ? { evidence } : {}) };
        });
        const missing = allocations.filter(g => g.sales === null || g.cost === null);
        const reason = (missingOlder ? 'Respaldo conjunto 2024: la composición 2025 omite segmentos con evidencia mensual en 2024. ' : a.rows ? '' : a.reason + ' ')
            + (missing.length ? 'Composición condicional: ' + missing.map(g => g.gender + '/' + g.type).join(', ') + ' sin referencia mensual; no se asigna cero. Los subtotales no representan cobertura completa.' : 'Composición conjunta con cobertura de todos los grupos identificados.');
        return { ...base, mode: 'estimated' as const, status: missing.length ? 'partial' as const : 'available' as const, sales: qs.value, cost: qc.value,
            unassignedSales: amount(sales - sum(allocatedSales)), unassignedCost: amount(cost - sum(allocatedCost)), referenceYear, allocations, reason,
            quantization: 'Quantum 0,000000001 MM CLP; delta venta ' + qs.difference + '; delta costo ' + qc.difference + '.',
            provenance: (projection ? 'Planificación base prospectiva; corte financiero septiembre 2026. ' : '') + (d.origin === 'HISTORICAL' ? 'Proyección estadística desde histórico GT; no REAL de octubre. ' : d.origin === 'REAL' ? 'Distribuido desde REAL agregado; GT ESTIMADO, no venta observada por GT. ' : 'Proyectado desde FORECAST agregado; total y reparto GT estimados. ')
                + d.provenance + ' Referencia mensual conjunta ' + d.month + '/' + referenceYear + ' · ' + s.sources.commercial.table + ' · versión ' + s.sources.commercial.version
                + '. Participaciones de venta y costo separadas; márgenes calculados, no margen común. ' + (recovery ? 'Cobertura ampliada mediante evidencia propia o comparables del mismo Tipo; se renormaliza conjuntamente el universo, incluidos los grupos previos. ' : '') + reason };
    });
    return { brand: s.brand, className: s.className, year: 2026, revision, ...(projection ? { projection: { cutoffMonth: projection.cutoffMonth, policy: projection.revision, ...(projection.aggregateActual ? { aggregateActual: projection.aggregateActual } : {}), ...(projection.hybridActuals ? { hybridActuals: projection.hybridActuals } : {}), ...(projection.receiptCommercialReference ? { receiptCommercialReference: projection.receiptCommercialReference } : {}) } } : {}), months };
}
export function createIntermediateCommercialCache() {
    const cache = new Map<string, JointCommercialDistribution>();
    return { read(s: ObservedPlanningSnapshot, t: ToolboxSalesResponse) {
            const key = JSON.stringify([s.brand, s.className, s.year, s.revision, s.fetchedAt, s.sources.commercial.table, s.sources.commercial.version, s.commercialReference?.table, s.commercialReference?.version, s.commercialReference?.scope, t.brand, t.className, t.year, t.table, t.selectionPolicy, t.cacheVersion, t.scenarios.map(x => [x.scenario, x.executionDate])]);
            const held = cache.get(key);
            if (held)
                return held;
            const result = distributeIntermediateCommercial(s, t);
            if (cache.size >= 20)
                cache.delete(cache.keys().next().value!);
            cache.set(key, result);
            return result;
        } };
}
export type IntermediateCommercialCache = ReturnType<typeof createIntermediateCommercialCache>;
export function selectedIntermediateCommercial(d: JointCommercialDistribution, scope: GtcHistoryFilters, month: number) {
    const m = d.months.find(m => m.month === month);
    if (!m || d.brand !== scope.brand || d.className !== scope.className || d.year !== scope.year || scope.collection !== GTC_ALL)
        return null;
    const selected = m.allocations.filter(g => (scope.gender === GTC_ALL || JSON.stringify(g.gender) === scope.gender) && (scope.type === GTC_ALL || JSON.stringify(g.type) === scope.type));
    const available = selected.filter(g => g.sales !== null && g.cost !== null), missing = selected.filter(g => g.sales === null || g.cost === null);
    const total = (field: 'sales' | 'cost') => available.length ? Number(amount(sum(available.map(g => inventoryUnits(g[field], 9))))) : null;
    return { month: m, selected, sales: total('sales'), cost: total('cost'), partial: missing.length > 0,
        description: m.provenance + ' ' + m.quantization + ' ' + selected.filter(g => g.evidence).map(g => g.gender + '/' + g.type + ': ' + g.evidence!.description).join(' ') + ' ' + (missing.length ? 'Subtotal parcial: faltan ' + missing.map(g => g.gender + '/' + g.type).join(', ') + '. No es cero ni un total completo.' : 'Suma exacta de los Tipos compatibles del contexto.') };
}

/** Three-month paired commercial coverage, independent from the financial trajectory status. */
export function selectedCommercialCoverage(d: JointCommercialDistribution | null, scope: GtcHistoryFilters) {
    if (!d || scope.year !== 2026 || d.brand !== scope.brand || d.className !== scope.className || scope.collection !== GTC_ALL) return null;
    const months = d.months.filter(m => m.month >= 10 && m.month <= 12);
    const groups = [...new Map(months.flatMap(m => m.allocations.filter(g => (scope.gender === GTC_ALL || JSON.stringify(g.gender) === scope.gender)
        && (scope.type === GTC_ALL || JSON.stringify(g.type) === scope.type)).map(g => [g.id, g] as const))).values()];
    const coverage = groups.map(g => {
        const available = months.filter(m => m.mode === 'estimated' && m.allocations.some(a => a.id === g.id && a.sales !== null && a.cost !== null)).length;
        return { id: g.id, gender: g.gender, type: g.type, availableMonths: available, state: available === 3 ? 'complete' : available > 0 ? 'partial' : 'pending' };
    });
    return { total: groups.length, complete: coverage.filter(g => g.state === 'complete').length, partial: coverage.filter(g => g.state === 'partial').length,
        pending: coverage.filter(g => g.state === 'pending').length, groups: coverage };
}
