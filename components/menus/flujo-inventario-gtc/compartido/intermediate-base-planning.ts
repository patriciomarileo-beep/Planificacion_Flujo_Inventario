import { selectV2CommercialMonths } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2';
import type { ToolboxSalesResponse } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import { distributeIntermediateCommercial, selectIntermediateCommercialReference, OCTOBER_AGGREGATE_REAL_POLICY, HYBRID_MONTHLY_REAL_POLICY } from './intermediate-commercial-distribution';
import type { CommercialProjectionDecision, JointCommercialDistribution, HybridAggregateActual } from './intermediate-commercial-distribution';
import { validateObservedPlanningSnapshot } from './observed-inventory-planning';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import { authorizedMeanReceiptMonth } from './intermediate-receipt-anchor';
import type { ReceiptScenarioAnchor } from './intermediate-receipt-anchor';
import type { SegmentCommercial } from './segment-reconstruction-2026';
import { COMMERCIAL_COVERAGE_METHOD } from './intermediate-commercial-coverage';
import { hybridReceiptBase } from './planning-hybrid-receipts';
import { inventoryMoney } from './inventory-distribution-money';

export const BASE_PLANNING_POLICY = 'september-2026-prospective-minimum-v1';
export const ALIGNED_BASE_COMMERCIAL_POLICY = BASE_PLANNING_POLICY + ':' + COMMERCIAL_COVERAGE_METHOD + ':' + OCTOBER_AGGREGATE_REAL_POLICY;
export const HYBRID_BASE_COMMERCIAL_POLICY = BASE_PLANNING_POLICY + ':' + COMMERCIAL_COVERAGE_METHOD + ':' + HYBRID_MONTHLY_REAL_POLICY;
export const BASE_PLANNING_NOTICE = 'Planificación base · Proyección octubre–diciembre 2026';
const table = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_TBX_VENTA_TRX_INV_ERP_CL';
const id = (r: SegmentCommercial) => JSON.stringify([r.gender, r.type]);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
function ytd(rows: SegmentCommercial[], year: number) {
    const selected = rows.filter(r => r.year === year && r.month >= 1 && r.month <= 9);
    if (new Set(selected.map(r => JSON.stringify([r.month, r.collection, r.gender, r.type]))).size !== selected.length
        || selected.some(r => !r.gender || !r.type || r.invalidSales || r.invalidCost || !finite(r.sales) || !finite(r.cost) || !Number.isInteger(r.records) || r.records <= 0))
        throw Error('Histórico enero–septiembre con clasificación, importes o claves inválidas.');
    return selected;
}
/** October is derived solely from historical GT and Jan-Sep 2026. Never inspect October REAL. */
export function octoberProspectiveCommercial(s: ObservedPlanningSnapshot): CommercialProjectionDecision {
    const empty: CommercialProjectionDecision = { month: 10, sales: null, cost: null, status: 'pending', scenario: null, origin: 'HISTORICAL',
        provenance: 'Proyección octubre desde septiembre; no se utiliza REAL posterior al corte.', reason: '' };
    try {
        const ref = s.commercialReference, frame = selectIntermediateCommercialReference(s, 10);
        if (!ref || ref.table !== table || ref.version !== s.sources.commercial.version || !frame.rows) throw Error(frame.reason || 'Sin referencia mensual GT elegible.');
        for (const year of [frame.year, 2026]) for (let month = 1; month <= 9; month++)
            if (!ref.auditedPeriods.some(p => p.year === year && p.month === month && p.state === 'passed')) throw Error('Falta control de extracción enero–septiembre ' + year + '.');
        const previous = ytd(ref.rows, frame.year), current = ytd(s.commercial, 2026);
        const historicalIds = new Set(previous.map(id)), currentIds = new Set(current.map(id));
        const common = new Set([...historicalIds].filter(g => currentIds.has(g)));
        if (!common.size) throw Error('No hay una cohorte GT común para comparar enero–septiembre.');
        const total = (rows: SegmentCommercial[], key: 'sales' | 'cost') => rows.filter(r => common.has(id(r))).reduce((n, r) => n + r[key]!, 0);
        const historicalSales = total(previous, 'sales'), historicalCost = total(previous, 'cost');
        const currentSales = total(current, 'sales'), currentCost = total(current, 'cost');
        if (![historicalSales, historicalCost, currentSales, currentCost].every(v => finite(v) && v > 0)) throw Error('Totales comparables no positivos o no calculables.');
        const salesFactor = currentSales / historicalSales, costFactor = currentCost / historicalCost;
        const sales = Number(inventoryMoney(frame.rows.reduce((n, r) => n + r.sales, 0n), 9)) * salesFactor;
        const cost = Number(inventoryMoney(frame.rows.reduce((n, r) => n + r.cost, 0n), 9)) * costFactor;
        if (![sales, cost].every(v => finite(v) && v > 0 && v <= Number.MAX_SAFE_INTEGER)) throw Error('Pareja proyectada inválida.');
        const provenance = 'ESTIMACIÓN PROSPECTIVA, no REAL de octubre. Total octubre GT ' + frame.year
            + ' × evolución enero–septiembre 2026/' + frame.year + ' de la cohorte común de ' + common.size + ' grupos. '
            + 'Venta: ' + currentSales + '/' + historicalSales + ' = ' + salesFactor + '; costo: ' + currentCost + '/' + historicalCost + ' = ' + costFactor + '. '
            + 'Factores independientes; se conserva el mix mensual conjunto histórico, sin imputar cero a grupos ausentes. '
            + 'No se calibra con Toolbox ni con datos GT posteriores a septiembre. Fuente ' + ref.table + ' · versión ' + ref.version + '. '
            + 'Control de extracción técnico; no certifica demanda, disponibilidad física ni aprobación financiera. ' + frame.reason;
        return { ...empty, sales, cost, status: 'available', scenario: 'GT-' + frame.year + '-YTD-SEP', provenance, reason: provenance };
    } catch (error) {
        return { ...empty, reason: 'Proyección de octubre no disponible: ' + (error instanceof Error ? error.message : 'Insumos incompatibles.') };
    }
}
/** Hybrid only: the monthly parent owns its sale/cost pair. GT attribution remains the existing estimator. */
function hybridMonthlyCommercial(s: ObservedPlanningSnapshot, t: ToolboxSalesResponse,
    options: { recoverCoverage?: boolean; alignOctoberActual?: boolean }): JointCommercialDistribution {
    const reference = distributeBaseCommercial(hybridReceiptBase(s), t, options);
    const cutoffMonth = 9 as const, selected = selectV2CommercialMonths(t, s);
    const decisions: CommercialProjectionDecision[] = reference.months.map(m => {
        if (m.month <= cutoffMonth) return { month: m.month, sales: m.originalSales, cost: m.originalCost,
            scenario: m.scenario, origin: m.origin, status: m.mode === 'observed' || m.status !== 'pending' ? 'available' : 'pending',
            provenance: m.provenance, reason: m.reason };
        const parent = selected.find(p => p.month === m.month)!;
        return { ...parent, provenance: parent.origin === 'REAL'
            ? 'Actualizaci\u00f3n comercial mensual con REAL agregado; desglose GT estimado, no REAL directo por G\u00e9nero/Tipo. ' + parent.provenance
            : 'Selecci\u00f3n mensual del mismo control Marca/Clase; desglose GT estimado cuando exista pareja compatible. ' + parent.provenance };
    });
    const actuals: HybridAggregateActual[] = selected.filter(m => m.month > cutoffMonth && m.status === 'available' && m.origin === 'REAL'
        && m.scenario === '2026E' && m.sales !== null && m.cost !== null && m.sales >= 0 && m.cost >= 0 && !!m.revision && !!m.executionDate)
        .map(m => ({ method: HYBRID_MONTHLY_REAL_POLICY, month: m.month, scenario: '2026E' as const, table: t.table,
            revision: m.revision!, executionDate: m.executionDate!, records: m.records, sales: m.sales!, cost: m.cost! }));
    return distributeIntermediateCommercial(s, t, { cutoffMonth, revision: HYBRID_BASE_COMMERCIAL_POLICY, decisions, recoverCoverage: options.recoverCoverage,
        hybridActuals: { model: 'hybrid', snapshotRevision: s.revision, months: actuals }, receiptCommercialReference: reference });
}
/** Reuse the monthly source validator and joint allocator; October aggregate REAL requires explicit opt-in. */
export function distributeBaseCommercial(s: ObservedPlanningSnapshot, t: ToolboxSalesResponse, options: { recoverCoverage?: boolean; alignOctoberActual?: boolean } = {}): JointCommercialDistribution {
    if (options.alignOctoberActual && s.kind === 'hybrid-inventory-planning-2026' && s.hybridReceipts?.source.identity.model === 'hybrid')
        return hybridMonthlyCommercial(s, t, options);
    const prospective = { ...t, scenarios: t.scenarios.filter(x => x.scenario === '2026FR') };
    const decisions: CommercialProjectionDecision[] = selectV2CommercialMonths(prospective, s).map(m => m.month === 10
        ? m.status === 'available' && m.executionDate && m.executionDate <= '2026-09-30'
            ? { ...m, provenance: 'FORECAST de octubre publicado antes del corte financiero de septiembre. ' + m.provenance }
            : octoberProspectiveCommercial(s) : {
        ...m, provenance: 'Planificación prospectiva: FORECAST publicado en la revisión indicada; no es una instantánea demostrada al 30 de septiembre. ' + m.provenance,
    });
    const actual = options.alignOctoberActual ? selectV2CommercialMonths(t, s).find(m => m.month === 10) : undefined;
    const eligible = actual?.status === 'available' && actual.origin === 'REAL' && actual.scenario === '2026E'
        && actual.sales !== null && actual.cost !== null && actual.sales >= 0 && actual.cost >= 0 && !!actual.revision && !!actual.executionDate;
    // Later REAL months remain excluded; financial history still ends in September.
    const aligned = eligible ? decisions.map(m => m.month === 10 ? { ...actual,
        provenance: 'Actualización comercial con REAL agregado de octubre; desglose GT estimado. No es un forecast conocido al cierre de septiembre. ' + actual.provenance } : m) : decisions;
    const revision = options.alignOctoberActual ? ALIGNED_BASE_COMMERCIAL_POLICY : BASE_PLANNING_POLICY + (options.recoverCoverage ? ':' + COMMERCIAL_COVERAGE_METHOD : '');
    return distributeIntermediateCommercial(s, eligible ? t : prospective, { cutoffMonth: 9, revision, decisions: aligned, recoverCoverage: options.recoverCoverage,
        ...(eligible ? { aggregateActual: { method: OCTOBER_AGGREGATE_REAL_POLICY, month: 10, scenario: '2026E', table: t.table,
            revision: actual.revision!, executionDate: actual.executionDate!, records: actual.records, sales: actual.sales!, cost: actual.cost! } } : {}) });
}
/** Same financial version and source-backed historical references; the general sheet is never overwritten. */
export function baseReceiptAnchor(s: ObservedPlanningSnapshot, a: ReceiptScenarioAnchor | null, options: { historicalHypothesis?: boolean } = {}): ReceiptScenarioAnchor | null {
    if (!a || !a.ready || a.brand !== s.brand || a.className !== s.className || a.year !== 2026 || a.sourceModifiedAt !== s.sources.financial.version
        || a.source !== 'effective-v2-general-plan' || a.unit !== 'MMCLP' || !a.historyVersion || !a.id) return null;
    if (!options.historicalHypothesis) {
        const months: ReceiptScenarioAnchor['months'] = a.months.map(m => m.kind === 'manual' || authorizedMeanReceiptMonth(a, m.month) ? m : {
            month: m.month, value: null, kind: 'pending',
            origin: 'Pendiente: ingreso futuro sin fuente autorizada. No se recuperan planes guardados ni se extrapola historia automáticamente.',
            reason: 'Falta una fuente de ingresos futuros validada.',
        });
        return { ...a, id: JSON.stringify(['automatic-original-sources-v1', a.brand, a.className, a.historyVersion, a.sourceModifiedAt, months]), months };
    }
    if (a.months.some(m => m.kind === 'saved-plan')) return null;
    const entries = (a.historicalReferences ?? []).filter(r => r.month === 10 && [2024, 2025].includes(r.year));
    const eligible = (year: number) => { const rows = entries.filter(r => r.year === year); return rows.length === 1 && finite(rows[0].value) && rows[0].value > 0 ? rows[0] : null; };
    const preferred = eligible(2025), fallback = eligible(2024), ref = preferred ?? fallback;
    const origin = ref ? 'Ingreso proyectado de octubre — referencia histórica ' + ref.year + '. Patrón mensual nominal a costo, sin crecimiento; no recepción confirmada. '
        + (preferred && fallback ? 'Incertidumbre: octubre 2024 = ' + fallback.value + ' MM$; octubre 2025 = ' + preferred.value + ' MM$. No se promedian. ' : 'Comparación histórica adicional no disponible. ')
        + 'Fuente financiera ' + s.sources.financial.table + ' · versión ' + a.sourceModifiedAt + '.' : 'Sin referencia histórica mensual de ingresos elegible; no se utiliza el cero publicado ni el ajuste residual de octubre.';
    const october = { month: 10, value: ref?.value ?? null, kind: ref ? 'general-reference' as const : 'pending' as const, origin,
        ...(ref ? { reference: ref } : {}), reason: origin };
    const months = [october, ...a.months.filter(m => m.month === 11 || m.month === 12)];
    return { ...a, id: JSON.stringify([BASE_PLANNING_POLICY, a.id, a.sourceModifiedAt, months]), months };
}
/** Cache one full joint commercial scenario per parent and effective revisions, never per selected GT. */
export function createBaseCommercialCache(options: { recoverCoverage?: boolean; alignOctoberActual?: boolean } = {}) {
    const cache = new Map<string, JointCommercialDistribution>();
    return { read(s: ObservedPlanningSnapshot, t: ToolboxSalesResponse, now = Date.now()) {
        validateObservedPlanningSnapshot(s, s, now);
        const key = JSON.stringify([BASE_PLANNING_POLICY, options.recoverCoverage ?? false, options.alignOctoberActual ?? false, s.brand, s.className, s.revision, s.fetchedAt, s.commercialReference,
            s.commercial.filter(r => r.month <= 9), t.brand, t.className, t.year, t.table, t.source, t.selectionPolicy, t.cacheVersion,
            t.scenarios.filter(x => x.scenario === '2026FR' || options.alignOctoberActual && x.scenario === '2026E')]);
        const held = cache.get(key); if (held) return held;
        const result = distributeBaseCommercial(s, t, options);
        if (cache.size >= 20) cache.delete(cache.keys().next().value!);
        cache.set(key, result); return result;
    } };
}
