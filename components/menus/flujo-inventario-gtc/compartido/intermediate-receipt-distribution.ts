import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { inventoryApportion, inventoryUnits, inventoryMoney, quantizeInventorySource } from './inventory-distribution-money';
import type { ReceiptScenarioAnchor } from './intermediate-receipt-anchor';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import type { JointCommercialDistribution } from './intermediate-commercial-distribution';
import type { GtcHistoryFilters } from './gtc-history-model';
/** Independent receipt evidence only. Commercial proportions cannot satisfy this contract. */
export interface IndependentReceiptBasis {
    kind: 'independent-gt-receipts';
    brand: string;
    className: string;
    year: 2026;
    observationRevision: string;
    anchorHistoryVersion: string;
    sourceTable: string;
    sourceRevision: string;
    unit: 'MMCLP';
    frames: Array<{
        year: 2024 | 2025;
        month: number;
        parentTotal: string;
        parentCoverage: 'complete' | 'unknown';
        quality: 'eligible' | 'rejected';
        zeroCertified: boolean;
        reference: string;
        rows: Array<{
            groupId: string;
            value: string | null;
            records: number;
            coverage: 'observed' | 'certified-zero' | 'unknown';
        }>;
    }>;
}
export interface ProjectedReceiptMonth {
    month: number;
    total: string | null;
    assigned: string | null;
    unassigned: string | null;
    referenceYear: number | null;
    status: 'observed' | 'provisional' | 'partial' | 'pending';
    reason: string;
    origin: string;
    rows: Array<{
        groupId: string;
        gender: string | null;
        type: string | null;
        value: string | null;
        share: number | null;
    }>;
}
export interface ProjectedReceipts {
    brand: string;
    className: string;
    year: 2026;
    scenarioId: string;
    revision: string;
    months: ProjectedReceiptMonth[];
}
const money = (v: bigint) => inventoryMoney(v, 9);
const SOURCE_PREFIX = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_';
/** A financial allocation adapter, never an inventory or commercial forecasting engine. */
export function distributeIntermediateReceipts(s: ObservedPlanningSnapshot, a: ReceiptScenarioAnchor | null, basis: IndependentReceiptBasis | null = null): ProjectedReceipts {
    const groups = s.study.input.composition.groups;
    const identity = JSON.stringify([s.revision, a?.id, basis]);
    const compatible = a && a.year === 2026 && a.brand === s.brand && a.className === s.className && a.ready && a.historyVersion && a.unit === 'MMCLP' && a.source === 'effective-v2-general-plan';
    const basisMatches = compatible && basis?.kind === 'independent-gt-receipts' && basis.brand === s.brand && basis.className === s.className && basis.year === 2026
        && basis.unit === 'MMCLP' && basis.observationRevision === s.revision && basis.anchorHistoryVersion === a.historyVersion
        && ['TB_PLAN_FLUJO_INVENTARIO', 'TB_REPORTE_ACUMULATIVO'].some(t => basis.sourceTable === SOURCE_PREFIX + t) && Number.isFinite(Date.parse(basis.sourceRevision));
    const months = [10, 11, 12].map((month): ProjectedReceiptMonth => {
        const blank = groups.map(g => ({ groupId: g.id, gender: g.gender, type: g.type, value: null, share: null }));
        const out: ProjectedReceiptMonth = { month, total: null, assigned: null, unassigned: null, referenceYear: null, status: 'pending', reason: '', origin: '', rows: blank };
        if (s.year !== 2026 || new Set(groups.map(g => g.id)).size !== groups.length || !groups.length)
            return { ...out, reason: 'Universo financiero incompatible.' };
        if (s.study.input.months.some(m => m.month === month))
            return { ...out, status: 'observed', reason: 'El mes pertenece a la reconstrucción observada; no se sustituye.' };
        const matches = a?.months.filter(m => m.month === month) ?? [], anchor = matches[0];
        if (!compatible || matches.length !== 1 || !anchor || (anchor.kind === 'pending' || anchor.kind === 'saved-plan') || anchor.value === null || !Number.isFinite(anchor.value) || anchor.value < 0)
            return { ...out, reason: 'Falta un ancla futura utilizable de la hoja general. ' + (anchor?.reason ?? 'No hay escenario compatible.') };
        const conversion = quantizeInventorySource(anchor.value, 9), total = inventoryUnits(conversion.value, 9), base = { ...out, total: money(total), assigned: '0', unassigned: money(total),
            origin: 'Ancla de ingresos del escenario general · ' + anchor.kind + ' · ' + anchor.origin + ' · revisión ' + a!.historyVersion + '. Estimación provisional, no recepción física observada por GT. Quantum 0,000000001 MM CLP; delta de conversión ' + conversion.difference + ' MM CLP.' };
        if (!a!.sourceModifiedAt || a!.sourceModifiedAt !== s.sources?.financial?.version)
            return { ...base, reason: 'El ancla y la reconstrucción no tienen la misma revisión financiera verificada; el total no se atribuye entre GT.' };
        if (basisMatches && basis!.sourceTable === SOURCE_PREFIX + 'TB_PLAN_FLUJO_INVENTARIO' && basis!.sourceRevision !== a!.sourceModifiedAt)
            return { ...base, reason: 'La referencia de ingresos y el ancla usan versiones distintas de TB_PLAN_FLUJO_INVENTARIO.' };
        if (!basisMatches)
            return { ...base, reason: basis ? 'La evidencia GT es incompatible con Marca/Clase, unidad, identidad o revisión de las fuentes; no se mezcla con el ancla.' : 'El ancla existe, pero falta evidencia mensual independiente de recepciones por GT. Los contratos actuales son por Colección o Género; no incluyen Tipo. H4.2 atribuye el histórico con una composición comercial y no certifica pesos de recepción 2024/2025. No se reutilizan pesos de venta/costo.' };
        const reasons: string[] = [];
        for (const year of [2025, 2024] as const) {
            const frames = basis!.frames.filter(f => f.year === year && f.month === month), f = frames[0];
            if (frames.length !== 1 || !f || f.parentCoverage !== 'complete' || f.quality !== 'eligible' || !f.reference.trim()) {
                reasons.push(year + ': referencia o cobertura no elegible.');
                continue;
            }
            let denominator: bigint;
            try {
                denominator = inventoryUnits(f.parentTotal, 9);
            }
            catch {
                reasons.push(year + ': total histórico inválido.');
                continue;
            }
            if (denominator < 0n || new Set(f.rows.map(r => r.groupId)).size !== f.rows.length || f.rows.some(r => !groups.some(g => g.id === r.groupId))) {
                reasons.push(year + ': identidades o denominador incompatibles.');
                continue;
            }
            const known: Array<{
                groupId: string;
                value: bigint;
            }> = [];
            let invalid = false;
            for (const r of f.rows) {
                if (r.coverage === 'unknown' || r.value === null)
                    continue;
                try {
                    const value = inventoryUnits(r.value, 9);
                    if (value < 0n || !Number.isInteger(r.records) || r.records < 0 || r.coverage === 'observed' && r.records === 0 || r.coverage === 'certified-zero' && (value !== 0n || !f.zeroCertified)) {
                        invalid = true;
                        break;
                    }
                    known.push({ groupId: r.groupId, value });
                }
                catch {
                    invalid = true;
                    break;
                }
            }
            const sum = known.reduce((n, r) => n + r.value, 0n);
            if (invalid || !known.length || sum > denominator) {
                reasons.push(year + ': evidencia inválida o sobreasignación histórica.');
                continue;
            }
            if (denominator === 0n) {
                if (total !== 0n || !f.zeroCertified || known.length !== groups.length) {
                    reasons.push(year + ': denominador cero insuficiente para repartir el plan.');
                    continue;
                }
                return { ...base, status: 'provisional', assigned: '0', unassigned: '0', referenceYear: year,
                    rows: blank.map(g => ({ ...g, value: '0' })), reason: 'Plan total cero y referencia GT completa con cero certificado. Los ceros proyectados son supuestos del escenario, no datos GT observados de 2026.',
                    origin: base.origin + ' Referencia ' + year + '/' + month + ' · ' + f.reference + ' · ' + basis!.sourceRevision + '.' };
            }
            // Preserve the FULL independently controlled denominator. Missing GT weights remain unassigned.
            const residual = denominator - sum, weights = [...known.map(r => ({ id: r.groupId, cost: r.value })), { id: '__UNASSIGNED_RECEIPTS__', cost: residual }];
            const split = inventoryApportion(total, weights);
            const rows = blank.map(g => { const i = known.findIndex(r => r.groupId === g.groupId); return i < 0 ? g : { ...g, value: money(split[i]), share: Number(known[i].value) / Number(denominator) }; });
            const unassigned = split[split.length - 1], assigned = total - unassigned, partial = unassigned !== 0n || rows.some(r => r.value === null);
            return { ...base, rows, assigned: money(assigned), unassigned: money(unassigned), referenceYear: year, status: partial ? 'partial' : 'provisional',
                reason: (partial ? 'Cobertura GT parcial; el residual no se reparte entre los Tipos conocidos.' : 'Reparto conjunto completo a precisión monetaria, pendiente de validación financiera.') + ' ' + reasons.join(' '),
                origin: base.origin + ' Participaciones de RECEPCIONES ' + month + '/' + year + ' · ' + basis!.sourceTable + ' · versión ' + basis!.sourceRevision + ' · ' + f.reference + '.' };
        }
        return { ...base, reason: reasons.join(' ') + ' No hay referencia mensual GT de ingresos utilizable; se conserva íntegro el monto sin asignar.' };
    });
    return { brand: s.brand, className: s.className, year: 2026, scenarioId: a?.id ?? 'unavailable', revision: identity, months };
}
export function selectedIntermediateReceipts(d: ProjectedReceipts, scope: GtcHistoryFilters, month: number) {
    if (d.brand !== scope.brand || d.className !== scope.className || scope.year !== 2026 || scope.collection !== GTC_ALL)
        return null;
    const m = d.months.find(m => m.month === month);
    if (!m)
        return null;
    const selected = m.rows.filter(g => (scope.gender === GTC_ALL || JSON.stringify(g.gender) === scope.gender) && (scope.type === GTC_ALL || JSON.stringify(g.type) === scope.type));
    const known = selected.filter(g => g.value !== null);
    const value = known.length ? Number(money(known.reduce((n, g) => n + inventoryUnits(g.value, 9), 0n))) : null;
    return { month: m, value, partial: selected.length !== known.length, reason: m.reason + ' ' + (known.length !== selected.length ? 'Subtotal incompleto: faltan Tipos; no equivalen a cero.' : 'Suma de Tipos con evidencia compatible.') };
}
export function receiptOutflowPreparation(s: ObservedPlanningSnapshot, receipts: ProjectedReceipts, commercial: JointCommercialDistribution | null) {
    if (s.brand !== receipts.brand || s.className !== receipts.className || commercial && (commercial.brand !== s.brand || commercial.className !== s.className || commercial.year !== 2026))
        return [];
    return receipts.months.filter(m => m.status !== 'observed').flatMap(m => m.rows.map(g => {
        const opening = ['feasible', 'unreconciled'].includes(s.study.reconstruction.status) ? s.study.reconstruction.rows.find(r => r.month === m.month - 1 && r.groupId === g.groupId)?.closing ?? null : null;
        const outflow = commercial?.months.find(c => c.month === m.month)?.allocations.find(c => c.gender === g.gender && c.type === g.type);
        return { groupId: g.groupId, period: { year: 2026, month: m.month }, opening, receipts: g.value, receiptEvidence: m.origin + ' ' + m.reason,
            projectedOutflow: outflow?.cost ?? null, adjustments: null, receiptCoverage: g.value === null ? 'incomplete' : 'provisional', coverage: 'incomplete' as const, scenarioId: receipts.scenarioId, sourceRevision: receipts.revision,
            detailEvidence: 'projected' as const, readyForH41: false as const };
    }));
}
