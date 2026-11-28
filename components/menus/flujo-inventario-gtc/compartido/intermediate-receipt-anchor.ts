import { HISTORICAL_MEAN_RECEIPT_METHOD, HISTORICAL_MEAN_RECEIPT_SOURCE, meanReceiptForMonth } from './general-receipt-forecast';
import type { HistoricalMeanReceiptProjection } from './general-receipt-forecast';
import type { InventoryMonth } from './demo-data';
import type { AggregatePlanningReference } from './aggregate-planning-reference';
export interface ReceiptScenarioAnchor {
    brand: string;
    className: string;
    year: 2026;
    id: string;
    historyVersion: string;
    sourceModifiedAt: string | null;
    source: 'effective-v2-general-plan';
    unit: 'MMCLP';
    ready: boolean;
    historicalReferences?: Array<{ year: number; month: number; value: number }>;
    estimation?: HistoricalMeanReceiptProjection;
    months: Array<{
        month: number;
        value: number | null;
        kind: 'manual' | 'saved-plan' | 'general-reference' | 'estimated-history' | 'pending';
        origin: string;
        reference?: {
            year: number;
            month: number;
            value: number;
        };
        reason: string;
    }>;
}
/** Publish amounts ALREADY calculated by the general sheet. Never reproduce its formulas. */
export function generalReceiptAnchor(a: AggregatePlanningReference, ready: boolean, manual: Readonly<Record<string, string>> = {}, plan?: {
    id: string;
    updatedAt: string;
}, history?: readonly InventoryMonth[]): ReceiptScenarioAnchor | null {
    if (a.year !== 2026 || !a.brand || a.className.startsWith('__'))
        return null;
    const historyVersion = a.receiptHistoryVersion ?? '';
    const sourceModifiedAt = a.receiptSourceModifiedAt ?? null;
    const sourceReady = Number.isFinite(Date.parse(sourceModifiedAt ?? '')) && ready && a.receiptsReady === true && !!historyVersion && !!a.receiptScenarioId;
    const months = [10, 11, 12].map(month => {
        const rows = a.rows.filter(r => r.year === 2026 && r.month === month), r = rows[0], origin = r?.receiptsOrigin ?? '', reference = a.receiptReferences?.[month];
        const manualReceipt = Object.hasOwn(manual, '2026-' + month) && !r?.readOnly;
        const stored = origin.startsWith('Plan guardado') || !!plan;
        const historical = !!reference && reference.month === month && reference.year <= 2026 && reference.year >= 2000 && Number.isFinite(reference.value) && reference.value >= 0
            && (/Patrón BigQuery|Histórico BigQuery/.test(origin));
        const kind = !stored && manualReceipt ? 'manual' as const : !stored && historical ? 'general-reference' as const : 'pending' as const;
        const usable = sourceReady && rows.length === 1 && r.receipts !== null && Number.isFinite(r.receipts) && r.receipts >= 0 && r.receipts <= Number.MAX_SAFE_INTEGER && kind !== 'pending'
            && !origin.includes('Sin datos');
        return { month, value: usable ? r.receipts : null, kind: usable ? kind : 'pending' as const, origin: stored ? 'Plan guardado excluido de la planificación automática.' : origin,
            reference: kind === 'general-reference' ? reference : undefined,
            reason: usable ? 'Ancla efectiva de simulación; no certifica recepción física ni ausencia de movimientos por GT.'
                : 'Ancla de ingresos no verificable: fuente/corte no listo, importe inválido o cero por ausencia de datos.' };
    });
    const historicalReferences = history && sourceReady ? history.filter(r => r.source === 'bigquery' && r.quality === 'observed'
        && [2024, 2025].includes(r.year) && r.month >= 10 && r.month <= 12
        && (r.receiptsEvidence ?? 0) > 0 && Number.isFinite(r.receipts) && r.receipts >= 0
        && r.daysEvidence?.table === 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO'
        && r.daysEvidence.collectionsUnique && r.daysEvidence.segmentsComplete
        && Number(r.daysEvidence.version) === Date.parse(sourceModifiedAt!))
        .map(r => ({ year: r.year, month: r.month, value: r.receipts })) : [];
    const id = JSON.stringify([a.brand, a.className, 2026, sourceReady, a.receiptScenarioId, historyVersion, sourceModifiedAt, plan?.id, plan?.updatedAt, months, ...(history ? [historicalReferences] : [])]);
    return { brand: a.brand, className: a.className, year: 2026, id, historyVersion, sourceModifiedAt, source: 'effective-v2-general-plan', unit: 'MMCLP', ready: sourceReady, months,
        ...(history ? { historicalReferences } : {}) };
}

/** Validate the explicit authorized estimate, not words in a source label or a saved result. */
export function authorizedMeanReceiptMonth(a: ReceiptScenarioAnchor, month: number): boolean {
    const p = a.estimation, entries = a.months.filter(m => m.month === month), m = entries[0];
    if (!p || !Array.isArray(p.months) || !a.ready || a.source !== 'effective-v2-general-plan' || a.unit !== 'MMCLP' || a.year !== 2026
        || !a.id || !a.historyVersion || p.brand !== a.brand || p.className !== a.className || p.year !== a.year
        || p.method !== HISTORICAL_MEAN_RECEIPT_METHOD || p.table !== HISTORICAL_MEAN_RECEIPT_SOURCE
        || p.historyVersion !== a.historyVersion || p.sourceModifiedAt !== a.sourceModifiedAt
        || !Number.isFinite(Date.parse(a.sourceModifiedAt ?? '')) || entries.length !== 1 || m.kind !== 'estimated-history') return false;
    const estimate = meanReceiptForMonth(p, a.year, month);
    if (!estimate || estimate.status !== 'estimated' || estimate.value === null || m.value !== estimate.value || m.origin !== estimate.origin) return false;
    const refs = estimate.references;
    return Array.isArray(refs) && refs.length === 2 && [2024, 2025].every(year => refs.filter(r => r.year === year).length === 1)
        && refs.every(r => r.month === month && Number.isFinite(r.value) && r.value >= 0 && r.value <= Number.MAX_SAFE_INTEGER
            && Number.isSafeInteger(r.records) && r.records > 0 && r.sourceVersion === String(Date.parse(a.sourceModifiedAt!)))
        && estimate.value === (refs[0].value + refs[1].value) / 2;
}
/** Share the already computed Marca/Clase M2 budget; navigation performs no estimate or allocation. */
export function connectEstimatedReceiptAnchor(a: ReceiptScenarioAnchor | null, estimation: HistoricalMeanReceiptProjection | null): ReceiptScenarioAnchor | null {
    if (!a || !estimation || !Array.isArray(estimation.months) || a.months.some(m => m.kind === 'saved-plan')) return a?.months.some(m => m.kind === 'saved-plan') ? null : a;
    const candidate: ReceiptScenarioAnchor = { ...a, estimation,
        id: JSON.stringify(['authorized-mean-receipts-gt-v1', a.brand, a.className, a.year, a.ready, a.historyVersion, a.sourceModifiedAt, estimation, a.months.filter(m => m.kind === 'manual')]),
        months: a.months.map(m => m.kind === 'manual' ? m : { month: m.month,
            kind: 'estimated-history', value: meanReceiptForMonth(estimation, a.year, m.month)?.value ?? null,
            origin: meanReceiptForMonth(estimation, a.year, m.month)?.origin ?? 'Estimación histórica pendiente.',
            reason: 'Promedio mensual original 2024/2025, provisional; no es recepción confirmada ni presupuesto aprobado.' }) };
    return { ...candidate, months: candidate.months.map(m => m.kind === 'manual' || authorizedMeanReceiptMonth(candidate, m.month) ? m
        : { month: m.month, value: null, kind: 'pending', origin: m.origin, reason: 'Estimación M2 sin evidencia o revisiones compatibles; no se sustituye por cero.' }) };
}
