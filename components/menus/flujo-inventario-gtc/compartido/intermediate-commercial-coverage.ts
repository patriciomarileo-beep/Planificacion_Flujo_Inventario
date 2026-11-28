import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import type { SegmentCommercial } from './segment-reconstruction-2026';
import { inventoryUnits, quantizeInventorySource } from './inventory-distribution-money';

export const COMMERCIAL_COVERAGE_METHOD = 'joint-evidence-coverage-v1';
// At least two quarters of registered activity before borrowing an aggregate monthly shape.
const MIN_SHARE_MONTHS = 6;
export interface CoverageWeight { id: string; gender: string; type: string; sales: bigint; cost: bigint }
export interface CommercialGroupEvidence { level: 'B' | 'C' | 'D'; confidence: 'historical-reference' | 'low' | 'insufficient'; description: string }
const q = (n: number) => inventoryUnits(quantizeInventorySource(n, 9).value, 9);
const total = (a: bigint[]) => a.reduce((n, v) => n + v, 0n);
const valid = (r: SegmentCommercial) => r.records > 0 && Number.isInteger(r.records) && !r.invalidSales && !r.invalidCost
    && r.sales !== null && r.cost !== null && Number.isFinite(r.sales) && Number.isFinite(r.cost);
function monthly(rows: SegmentCommercial[]) {
    if (new Set(rows.map(r => JSON.stringify([r.month, r.collection, r.gender, r.type]))).size !== rows.length || rows.some(r => !valid(r))) return null;
    const map = new Map<number, { sales: number; cost: number; records: number }>();
    for (const r of rows) { const m = map.get(r.month) ?? { sales: 0, cost: 0, records: 0 }; m.sales += r.sales!; m.cost += r.cost!; m.records += r.records; map.set(r.month, m); }
    return map;
}
const plausible = (sales: number, cost: number) => Number.isFinite(sales) && Number.isFinite(cost) && sales > 0 && cost > 0 && cost <= sales;
/** Evidence weights only: extends the existing joint allocator, never adds amounts to an already allocated total. */
export function recoverCommercialWeights(s: ObservedPlanningSnapshot, month: number, base: CoverageWeight[], referenceYear: number,
    alternatives: Array<{ year: number; rows?: CoverageWeight[] }>) {
    const weights = base.map(g => ({ ...g })), evidence = new Map<string, CommercialGroupEvidence>();
    const baseSales = total(base.map(g => g.sales)), baseCost = total(base.map(g => g.cost));
    const ref = s.commercialReference;
    for (const g of base) evidence.set(g.id, { level: 'B', confidence: 'historical-reference',
        description: 'Referencia del mismo Género/Tipo y mes de ' + referenceYear + '; distribución estimada, no movimiento GT observado. '
            + (g.cost > g.sales ? 'Advertencia: margen histórico negativo; no se convierte en peso positivo mediante valor absoluto.' : '') });
    for (const g of s.study.input.composition.groups) {
        if (weights.some(r => r.id === g.id)) continue;
        const reasons: string[] = [];
        // Only independently valid WHOLE frames can supply an alternate-year share.
        let found = false;
        for (const alternative of [...alternatives].sort((a, b) => a.year - b.year)) {
            const own = alternative.rows?.find(r => r.id === g.id);
            if (!own || !alternative.rows || own.sales <= 0n || own.cost <= 0n) continue;
            if (own.cost > own.sales) { reasons.push(alternative.year + ': margen mensual no razonable para una nueva estimación.'); continue; }
            const salesDen = total(alternative.rows.map(r => r.sales)), costDen = total(alternative.rows.map(r => r.cost));
            const sales = q(Number(baseSales) / 1e9 * Number(own.sales) / Number(salesDen));
            const cost = q(Number(baseCost) / 1e9 * Number(own.cost) / Number(costDen));
            if (sales <= 0n || cost <= 0n) continue;
            weights.push({ ...g, sales, cost });
            evidence.set(g.id, { level: 'B', confidence: 'historical-reference', description: 'Respaldo del mismo Género/Tipo en ' + month + '/' + alternative.year
                + '. Participaciones de venta y costo del marco conjunto alternativo, expresadas sobre los denominadores del marco principal ' + referenceYear
                + ' antes de normalizar todo el universo. No se añaden importes al forecast. Fuente ' + ref?.table + ' · versión ' + ref?.version + '.' });
            found = true; break;
        }
        if (found) continue;
        const current = s.commercial.filter(r => r.year === 2026 && r.month <= 9 && r.gender === g.gender && r.type === g.type);
        const own = monthly(current), months = [...(own?.keys() ?? [])].sort((a, b) => a - b);
        if (!own) reasons.push('Registros YTD inválidos o claves duplicadas; no se deduplican ni corrigen signos.');
        else if (months.length < MIN_SHARE_MONTHS || !months.includes(9)) reasons.push('Se requieren al menos seis meses registrados y actividad en septiembre para estimar desde una curva comparable; disponibles: ' + (months.join(', ') || 'ninguno') + '.');
        else if ([...own.values()].some(r => !plausible(r.sales, r.cost))) reasons.push('La pareja mensual YTD incluye netos negativos, cero no certificado o margen no razonable.');
        else if (!ref || ref.scope !== 'all-collections-all-gt' || ref.table !== s.sources.commercial.table || ref.version !== s.sources.commercial.version
            || months.some(m => !ref.auditedPeriods.some(p => p.year === 2026 && p.month === m && p.state === 'passed')
                || !ref.auditedPeriods.some(p => p.year === referenceYear && p.month === m && p.state === 'passed'))) reasons.push('Falta una revisión o control de extracción comparable.');
        else {
            // Use only months with a registered own pair in BOTH numerator and parent denominator.
            // No January absence is silently inserted as zero. No unrelated product curve is borrowed.
            const universe = new Set(s.study.input.composition.groups.map(r => r.id));
            const population = s.commercial.filter(r => r.year === 2026 && months.includes(r.month));
            const parent = monthly(population);
            if (!parent || population.some(r => !universe.has(JSON.stringify([r.gender, r.type])))
                || months.some(m => !parent.has(m) || !plausible(parent.get(m)!.sales, parent.get(m)!.cost))) {
                reasons.push('El total GT de los mismos meses no es completo a nivel de extracción, tiene claves inválidas o no conserva una pareja razonable.');
            } else {
                const sum = (map: Map<number, { sales: number; cost: number }>, field: 'sales' | 'cost') => months.reduce((n, m) => n + map.get(m)![field], 0);
                const ownSales = sum(own, 'sales'), ownCost = sum(own, 'cost'), parentSales = sum(parent, 'sales'), parentCost = sum(parent, 'cost');
                const saleShare = ownSales / parentSales, costShare = ownCost / parentCost;
                if (![saleShare, costShare].every(v => Number.isFinite(v) && v > 0 && v <= 1)) reasons.push('Participaciones propias fuera del total compatible; no se recortan porcentajes ni se cambia el denominador.');
                else {
                    const sales = q(Number(baseSales) / 1e9 * saleShare), cost = q(Number(baseCost) / 1e9 * costShare);
                    if (sales <= 0n || cost <= 0n) reasons.push('La referencia produce importes inferiores al quantum; no se inventa un valor positivo.');
                    else {
                        weights.push({ ...g, sales, cost });
                        evidence.set(g.id, { level: 'C', confidence: 'low', description: 'ESTIMACIÓN PROVISIONAL · Confianza baja. Participación propia de ' + g.gender + '/' + g.type
                            + ' en los meses registrados ' + months.join(', ') + ' de 2026 (' + current.reduce((n, r) => n + r.records, 0) + ' registros). '
                            + 'Peso venta = denominador histórico mensual principal × venta propia/venta total GT de esos mismos meses (' + ownSales + '/' + parentSales + ' = ' + saleShare + '); '
                            + 'peso costo con su propio cociente (' + ownCost + '/' + parentCost + ' = ' + costShare + '). '
                            + 'Ambos numeradores y denominadores usan exactamente los mismos meses; un mes propio ausente no se inserta como cero. '
                            + 'Sin curva anual propia comprobable: se supone continuidad de la participación relativa sobre la curva mensual agregada del escenario, no una estacionalidad propia demostrada. '
                            + 'No se copian curvas de otro Tipo ni se multiplica otra vez por estacionalidad. Todos los pesos, incluidos los previos, se normalizan conjuntamente. '
                            + 'Se requieren seis meses positivos, actividad en septiembre, márgenes mensuales razonables, extracción auditada y participaciones acotadas; no es una política aprobada por negocio. '
                            + 'No es movimiento GT observado ni utiliza REAL posterior a septiembre. Fuente ' + ref.table + ' · versión ' + ref.version + '.' });
                        found = true;
                    }
                }
            }
        }
        if (!found) evidence.set(g.id, { level: 'D', confidence: 'insufficient', description: 'Sin referencia mensual propia elegible de 2024/2025. ' + reasons.join(' ') + ' Mes pendiente; ausencia no equivale a demanda cero.' });
    }
    return { weights, evidence };
}
