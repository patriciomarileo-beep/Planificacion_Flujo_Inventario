import { hybridInventoryCalendarActive, hybridInventoryStockCalendar } from './planning-hybrid-financial-calendar';
import { hybridReceiptMonth } from './planning-hybrid-compatibility';
import { prepareReceiptPools, grantReceiptNeeds, receiptReservations } from './replenishment-receipt-constraints';
import type { ReceiptAllocationConstraints } from './replenishment-receipt-constraints';
import { evaluateFutureInventory, FUTURE_INVENTORY_POLICY } from './future-inventory-target';
import { INTERMEDIATE_COMMERCIAL_METHOD, compatibleEstimatedAggregateActual, compatibleHybridCommercialProjection } from './intermediate-commercial-distribution';
import type { JointCommercialDistribution, JointCommercialMonth, JointCommercialAllocation } from './intermediate-commercial-distribution';
import { inventoryMoney, inventoryUnits, quantizeInventorySource } from './inventory-distribution-money';
import { validateObservedPlanningSnapshot } from './observed-inventory-planning';
import { hybridReceiptBase } from './planning-hybrid-receipts';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import { authorizedMeanReceiptMonth } from './intermediate-receipt-anchor';
import type { ReceiptScenarioAnchor } from './intermediate-receipt-anchor';

export type ReplenishmentScenario = 'O1' | 'O2' | 'base-september';
export type ReplenishmentState = 'provisional' | 'incomplete' | 'infeasible' | 'blocked';
export interface ReplenishmentOptions { receiptConstraints?: ReceiptAllocationConstraints; scenario: ReplenishmentScenario; coverageDays?: 0 | 30; now?: number; allocationPolicy?: 'future-coverage' }
export interface ReplenishmentRow {
  id: string; gender: string; type: string; month: number;
  opening: string | null; receipts: string | null; adjustments: string | null; cost: string | null;
  stockOrigin?:'direct-conditioned'|'projected'; receiptOrigin?:'direct-conditioned'|'projected'|'pending';
  manualReceipts?: string | null; automaticReceipts?: string | null; receiptOperationId?: string | null;
  candidateClosing: string | null; closing: string | null; shortfall: string | null;
  minimumAssigned?: string | null; additionalAssigned?: string | null;
  minimumNeed: string | null; target: string | null; targetGap: string | null;
  state: ReplenishmentState; reason: string;
}
export interface ReplenishmentMonth {
  manualAssigned?: string | null; automaticAssigned?: string | null; reservedResidual?: string | null; unreservedResidual?: string | null;
  genderReservations?: Array<{ gender: string; target: string; assigned: string; pending: string }>;
  month: number; budget: string | null; assigned: string | null; residual: string | null;
  minimumAssigned?: string | null; additionalAssigned?: string | null;
  minimumNeed: string; shortfall: string; targetGap: string;
  origin: string; budgetQuantization: string; state: ReplenishmentState;
  rows: ReplenishmentRow[];
}
export interface JointReplenishment {
  brand: string; className: string; year: 2026; scenario: ReplenishmentScenario; coverageDays: 0 | 30;
  allocationPolicy?: 'future-coverage';
  revision: string; reason: string; lastObservedMonth: number | null;
  state: ReplenishmentState; months: ReplenishmentMonth[];
  independentInventory?:true;
}
export const REPLENISHMENT_METHOD = 'minimum-needs-joint-2026-v1';
export const COVERAGE_REPLENISHMENT_POLICY = 'future-coverage-30-v1';
export const HYBRID_REPLENISHMENT_POLICY = 'hybrid-effective-september-joint-replenishment-v1';
const q = (n: string | number) => inventoryUnits(n, 9);
const money = (n: bigint) => inventoryMoney(n, 9);
const positive = (n: bigint) => n > 0n ? n : 0n;
const total = (a: bigint[]) => a.reduce((n, v) => n + v, 0n);
const notice = 'SIMULACIÓN provisional, no recepción confirmada. Ajustes futuros supuestos en cero. Entradas disponibles antes del consumo mensual; fechas intramensuales no verificadas. ';

function compatible(s: ObservedPlanningSnapshot, c: JointCommercialDistribution, options: ReplenishmentOptions) {
  validateObservedPlanningSnapshot(s, { brand: s.brand, className: s.className, year: 2026 }, options.now);
  if (!['feasible', 'unreconciled'].includes(s.study.reconstruction.status)) throw Error('Reconstrucción histórica incompleta o inviable.');
  if (s.year !== 2026 || c.year !== 2026 || c.brand !== s.brand || c.className !== s.className) throw Error('Contextos comerciales e inventario incompatibles.');
  const revision = JSON.parse(c.revision) as unknown[];
  if (revision[0] !== INTERMEDIATE_COMMERCIAL_METHOD || revision[1] !== s.brand || revision[2] !== s.className || revision[3] !== 2026 || revision[4] !== s.revision) throw Error('La distribución comercial no pertenece a la revisión de inventario.');
  if (!['O1', 'O2', 'base-september'].includes(options.scenario) || ![0, 30].includes(options.coverageDays ?? 0)) throw Error('Escenario u objetivo no admitido.');
  if (options.allocationPolicy !== undefined && options.allocationPolicy !== 'future-coverage'
    || options.allocationPolicy && (options.scenario !== 'base-september' || options.coverageDays !== undefined && options.coverageDays !== FUTURE_INVENTORY_POLICY.referenceDays))
    throw Error('Política de cobertura incompatible con el escenario prospectivo.');
  if (options.receiptConstraints) {
    const p=options.receiptConstraints;
    if(p.mode!=='shadow-manual-receipts-v1'||options.scenario!=='base-september'||p.brand!==s.brand||p.className!==s.className
      ||p.year!==2026||p.snapshotRevision!==s.revision||p.commercialRevision!==c.revision
      ||new Set(p.months.map(m=>m.month)).size!==p.months.length||p.months.some(m=>hybridInventoryCalendarActive(s)?!Number.isInteger(m.month)||m.month<1||m.month>12:![11,12].includes(m.month)))
      throw Error('Restricciones manuales fuera de su contexto/revisión o período autorizado.');
  }
  const observed = s.study.input.months.map(m => m.month).sort((a, b) => a - b);
  const last = observed.at(-1);
  if (!last || !hybridInventoryCalendarActive(s)&&last < 9 || observed.some((m, i) => m !== i + 1)) throw Error('Falta un cierre observado continuo que alcance el inicio del horizonte de octubre.');
  if (new Set(c.months.map(m => m.month)).size !== c.months.length) throw Error('Mes comercial repetido.');
  const groups = s.study.input.composition.groups;
  if (groups.some(g => g.id !== JSON.stringify([g.gender, g.type]))) throw Error('Identidad GT incompatible.');
  if (options.scenario === 'base-september') {
    if (options.coverageDays && !options.allocationPolicy || c.projection?.cutoffMonth !== 9 || !c.projection.policy || c.months.some(m => m.month > 9 && m.origin === 'REAL' && !compatibleEstimatedAggregateActual(c, m))) throw Error('El escenario base requiere corte septiembre, insumos prospectivos y atribución mínima sin cobertura adicional.');
    return hybridInventoryCalendarActive(s)?last:9;
  }
  return last;
}
function frame(c: JointCommercialDistribution, month: number, ids: Set<string>, independent=false): JointCommercialMonth | null {
  const m = c.months.find(m => m.month === month);
  if (!m || !independent&&m.mode !== 'estimated' || !['available', 'partial'].includes(m.status) || m.cost === null) return null;
  if (m.allocations.length !== ids.size || new Set(m.allocations.map(g => g.id)).size !== ids.size || m.allocations.some(g => !ids.has(g.id) || g.id !== JSON.stringify([g.gender, g.type]))) return null;
  try {
    const values = m.allocations.filter(g => g.cost !== null).map(g => q(g.cost!));
    if (values.some(v => v < 0n) || m.unassignedCost === null || q(m.unassignedCost) < 0n || total(values) + q(m.unassignedCost) !== q(m.cost)) return null;
  } catch { return null; }
  return m;
}
/** A zero needs an explicit compatible proof; neither missing records nor a plain estimate certify it. */
function compatibleCommercialPair(g: JointCommercialAllocation | undefined, revision: string): boolean {
  if (!g || g.sales === null || g.cost === null) return false;
  try {
    const cost = q(g.cost);
    return q(g.sales) >= 0n && (cost > 0n ? !g.costEvidence : cost === 0n && g.costEvidence?.kind === 'certified-zero'
      && g.costEvidence.revision === revision && !!g.costEvidence.reference);
  } catch { return false; }
}
function coverageTarget(c: JointCommercialDistribution, id: string, month: number, stock: bigint): bigint | null {
  const assessment = evaluateFutureInventory({ groupId: id, close: { year: 2026, month }, stock: money(stock), stockState: 'compatible',
    stockProvenance: 'Cierre preliminar después del ingreso mínimo; propuesta de planificación.', costRevision: c.revision, compatible: true,
    horizonEnd: { year: 2026, month: 12 }, targetDays: FUTURE_INVENTORY_POLICY.referenceDays,
    costs: c.months.filter(m => m.month > month).map(m => {
      const g = m.allocations.find(g => g.id === id);
      return { groupId: id, year: 2026, month: m.month, value: g?.cost ?? null, revision: c.revision,
        evidence: compatibleCommercialPair(g, c.revision) ? g?.costEvidence ? 'certified-zero' as const : 'projected' as const : 'unknown' as const,
        zeroCertificate: g?.costEvidence?.reference, provenance: m.provenance };
    }) });
  const value = assessment.target.inventory;
  if (!value) return null;
  const numerator = BigInt(value.numerator) * 1_000_000_000n, denominator = BigInt(value.denominator);
  // Thirty days use one full month: the exact target must be representable in the input quantum.
  return numerator % denominator === 0n ? numerator / denominator : null;
}
function anchor(a: ReceiptScenarioAnchor | null, s: ObservedPlanningSnapshot, month: number) {
  if (!a || !a.ready || a.brand !== s.brand || a.className !== s.className || a.year !== 2026 || a.unit !== 'MMCLP'
    || a.source !== 'effective-v2-general-plan' || !a.id || !a.historyVersion || a.sourceModifiedAt !== s.sources.financial.version) return null;
  const entries = a.months.filter(m => m.month === month), m = entries[0];
  if (entries.length !== 1 || !['manual', 'general-reference', 'estimated-history'].includes(m.kind) || m.kind === 'estimated-history' && !authorizedMeanReceiptMonth(a, month) || m.value === null || !Number.isFinite(m.value) || m.value < 0 || m.value > Number.MAX_SAFE_INTEGER) return null;
  const converted = quantizeInventorySource(m.value, 9);
  return { value: q(converted.value), origin: m.origin, quantization: 'Conversión FLOAT64: ' + converted.original + ' → ' + converted.value + '; delta ' + converted.difference + ' MM$.' };
}
/** Joint future-only attribution. It never changes source costs, historical balances or the general plan. */
export function simulateJointReplenishment(s: ObservedPlanningSnapshot, c: JointCommercialDistribution, a: ReceiptScenarioAnchor | null, options: ReplenishmentOptions): JointReplenishment {
  const independent=options.scenario==='base-september'&&hybridInventoryCalendarActive(s);
  const coveragePolicy = options.allocationPolicy === 'future-coverage';
  const rebasedHybrid = options.scenario === 'base-september' && s.hybridStocks?.source.identity.model === 'hybrid'
    && c.projection?.hybridActuals?.snapshotRevision === s.revision && compatibleHybridCommercialProjection(c);
  const coverageDays = coveragePolicy ? FUTURE_INVENTORY_POLICY.referenceDays : options.coverageDays ?? 0;
  const revision = JSON.stringify([REPLENISHMENT_METHOD, s.brand, s.className, s.revision, s.fetchedAt, c.revision, a, options.scenario, coverageDays, ...(coveragePolicy ? [COVERAGE_REPLENISHMENT_POLICY] : []), ...(options.receiptConstraints ? [options.receiptConstraints] : []), ...(rebasedHybrid ? [HYBRID_REPLENISHMENT_POLICY] : [])]);
  const result: JointReplenishment = { brand: s.brand, className: s.className, year: 2026, scenario: options.scenario, coverageDays, revision,
    ...(coveragePolicy ? { allocationPolicy: 'future-coverage' as const } : {}), ...(independent?{independentInventory:true as const}:{}), reason: notice, lastObservedMonth: null, state: 'incomplete', months: [] };
  let last: number;
  try { last = compatible(s, c, options); } catch (error) { return { ...result, reason: 'Simulación no disponible: ' + (error instanceof Error ? error.message : 'Insumos incompatibles.') }; }
  const stocks=independent?hybridInventoryStockCalendar(s):null;
  result.lastObservedMonth = last;
  // Legacy receipt-only frames keep their existing assignments. A validated stock-complemented
  // Hybrid uses the ordinary joint allocator below, starting at its effective September close.
  // A subsequent commercial/receipt operation continues through the ordinary candidate evaluator.
  let preserved:JointReplenishment|null=null;
  if(s.hybridReceipts&&!rebasedHybrid&&!independent&&options.scenario==='base-september'&&!options.receiptConstraints
    &&!JSON.parse(c.revision).some((part:unknown)=>part&&typeof part==='object'&&'mode' in part)){
    const original=hybridReceiptBase(s),reference=c.projection?.receiptCommercialReference;
    const commercial=structuredClone(reference??c),parts=JSON.parse(commercial.revision),activeParts=JSON.parse(c.revision);
    // Recover commercial availability without recalculating grants from the new REAL costs.
    // The existing original commercial plan remains the sole reference for preserved future receipts.
    if(reference&&(reference.brand!==s.brand||reference.className!==s.className||reference.year!==s.year
      ||reference.projection?.hybridActuals||parts[4]!==original.revision||parts[5]!==activeParts[5]
      ||JSON.stringify(parts[6])!==JSON.stringify(activeParts[6])))
      return {...result,reason:'La referencia de ingresos conservados pertenece a otro contexto o revisi\u00f3n.'};
    parts[4]=original.revision;commercial.revision=JSON.stringify(parts);
    preserved=simulateJointReplenishment(original,commercial,a,options);
    if(preserved.months.length!==3)return {...result,reason:'No se pueden conservar las proyecciones originales: '+preserved.reason};
  }
  const groups = [...s.study.input.composition.groups].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const ids = new Set(groups.map(g => g.id));
  const futureMonths=Array.from({length:12},(_,i)=>i+1).filter(month=>month>last);
  const coverageEligible = new Set(coveragePolicy ? groups.filter(g => futureMonths.every(month => {
    const m = frame(c, month, ids,independent); return !!m && compatibleCommercialPair(m.allocations.find(a => a.id === g.id), c.revision);
  })).map(g => g.id) : []);
  const previous = new Map(groups.map(g => {
    const r = s.study.reconstruction.rows.find(r => r.month === last && r.groupId === g.id)!;
    return [g.id, { closing: r.closing as string | null, infeasible: false }];
  }));
  for (let month = independent?last+1:Math.max(10, last + 1); month <= 12; month++) {
    const commercial = frame(c, month, ids,independent), next = coverageDays && month < 12 ? frame(c, month + 1, ids,independent) : null;
    const prepared = groups.map(g => {
      const prior = previous.get(g.id)!, row = commercial?.allocations.find(a => a.id === g.id);
      const cost = coveragePolicy && !compatibleCommercialPair(row, c.revision) ? null : row?.cost ?? null, opening = prior.closing;
      const ready = opening !== null && cost !== null;
      const need = ready ? positive(q(cost) - q(opening)) : null;
      const nextCost = next?.allocations.find(a => a.id === g.id)?.cost ?? null;
      // No December extension to 2027. Missing future coverage does not invalidate the minimum floor.
      const target = coveragePolicy ? null : coverageDays === 0 ? 0n : nextCost === null ? null : q(nextCost);
      const directStock=stocks?.get(JSON.stringify([s.year,month,g.id]))?.direct??null;
      return { g, prior, cost, opening, ready, need, target, directStock };
    });
    const needs = prepared.filter(p => p.ready).map(p => ({ id: p.g.id, cost: p.need! }));
    const minimum = total(needs.map(n => n.cost));
    const source = month === 10 && options.scenario !== 'base-september' ? !commercial || !needs.length ? null : { value: options.scenario === 'O2' ? minimum : 0n,
      origin: options.scenario === 'O2' ? 'O2 · Ingreso mínimo HIPOTÉTICO de octubre, calculado desde los déficits conocidos; no es un ancla de BigQuery.' : 'O1 · Ingreso octubre = 0 SUPUESTO de análisis; no cero observado.', quantization: 'Supuesto calculado al quantum 0,000000001 MM$.' } : anchor(a, s, month);
    const assigned = new Map(groups.map(g => [g.id, 0n]));
    const constraint = options.receiptConstraints?.months.find(m=>m.month===month);
    const receipt=independent?hybridReceiptMonth(s.hybridReceipts!.source.context,month,
      s.hybridReceipts!.source.table.rows.filter(r=>Number(r.ANO)===s.year&&Number(r.MES)===month),groups,source?.value):null;
    // Existing General budget remains the control. Incompatible direct evidence is never clipped.
    const receiptReason=receipt?.reason||(receipt&&source&&receipt.sum>source.value?'El directo supera el control general; respaldo original conservado.':'');
    const fixed=receipt&&!receiptReason?receipt.direct:new Map<string,bigint>();
    for(const manual of constraint?.types??[])if(fixed.has(manual.id)&&q(manual.value)!==fixed.get(manual.id))throw Error('La asignación modificaría una recepción directa protegida.');
    const effectiveConstraint=fixed.size?{month,genders:constraint?.genders??[],types:[...(constraint?.types??[]).filter(t=>!fixed.has(t.id)),
      ...[...fixed].map(([id,value])=>({id,value:money(value),operationId:'tbx-direct'}))]}:constraint;
    const pools = source ? prepareReceiptPools(prepared.map(p=>({id:p.g.id,gender:p.g.gender,ready:p.ready||fixed.has(p.g.id)})),source.value,effectiveConstraint,assigned) : [];
    if(!source)for(const [id,value]of fixed)assigned.set(id,value);
    if(preserved&&source){
      const original=preserved.months.find(m=>m.month===month)!;
      for(const p of prepared){
        const value=original.rows.find(r=>r.id===p.g.id)?.receipts;
        if(value==null){p.ready=false;continue;}
        assigned.set(p.g.id,q(value));
      }
      if(pools.length===1)pools[0].residual=source.value-total([...assigned.values()]);
      if(pools.some(pool=>pool.residual<0n))return {...result,months:[],reason:'Las proyecciones originales exceden su presupuesto.'};
    }else for(const pool of pools)grantReceiptNeeds(pool,needs,assigned);
    let residual = source ? total(pools.map(p=>p.residual)) : null;
    const minimumAssigned = new Map(needs.map(n=>[n.id,assigned.get(n.id)!<n.cost?assigned.get(n.id)!:n.cost]));
    // Re-evaluate from this month's actual preliminary stock; previous extras already enter opening.
    if (coveragePolicy) for (const p of prepared) {
      const preliminary = p.ready && source ? q(p.opening!) + assigned.get(p.g.id)! - q(p.cost!) : null;
      p.target = coverageEligible.has(p.g.id) && preliminary !== null && preliminary >= 0n ? coverageTarget(c, p.g.id, month, preliminary) : null;
    }
    // The active coverage policy and legacy optional comparison share allocation mechanics; legacy budgets retain their original hypotheses.
    if (!preserved && residual !== null && residual > 0n && coverageDays) {
      const extra = prepared.filter(p => p.ready).map(p => ({ id: p.g.id,
        cost: p.target === null ? 0n : positive(q(p.cost!) + p.target - q(p.opening!) - assigned.get(p.g.id)!) }));
      for(const pool of pools)grantReceiptNeeds(pool,extra,assigned);
      residual=total(pools.map(p=>p.residual));
    }
    const reservations=constraint?receiptReservations(pools,prepared.map(p=>({id:p.g.id,gender:p.g.gender,ready:p.ready})),assigned):[];
    const rows: ReplenishmentRow[] = prepared.map(p => {
      const originalReceipt=preserved?.months.find(m=>m.month===month)?.rows.find(r=>r.id===p.g.id)?.receipts;
      const receipts = fixed.has(p.g.id)?money(fixed.get(p.g.id)!):preserved ? originalReceipt??null : p.ready && source ? money(assigned.get(p.g.id)!) : null;
      const adjustments=p.directStock===null?'0':p.opening===null||receipts===null||p.cost===null?null:money(q(p.directStock)-q(p.opening)-q(receipts)+q(p.cost));
      const candidate = p.ready && receipts !== null && adjustments!==null ? q(p.opening!) + q(receipts) + q(adjustments) - q(p.cost!) : null;
      const shortfall = candidate === null ? null : positive(-candidate);
      const closing = p.directStock??(candidate !== null && candidate >= 0n ? money(candidate) : null);
      const state: ReplenishmentState = p.directStock!==null?candidate===null?'incomplete':'provisional':p.prior.infeasible ? 'blocked' : p.opening === null ? 'blocked'
        : p.cost === null || !source || receipts === null ? 'incomplete' : candidate! < 0n ? 'infeasible' : 'provisional';
      const manual=constraint?.types.find(t=>t.id===p.g.id);
      const reason = (independent?'Flujo híbrido: cierres y recepciones directos condicionados, independientes de la disponibilidad comercial. '
        +(p.directStock!==null?'Cierre directo TBX; ajuste residual calculado si existen todos los movimientos, nunca ajuste observado. ':'Cierre proyectado desde el último cierre efectivo compatible. ')
        +(fixed.has(p.g.id)?'Recepción directa TBX protegida. ':receiptReason+' '):notice) + (manual?'Asignación TOTAL manual; operación '+manual.operationId+'. No aumenta el presupuesto. ':'') + (preserved&&receipts===null&&p.cost!==null&&p.opening!==null?'Asignaci\u00f3n futura original pendiente; no se presume ingreso cero ni se recalcula su reparto. ':!p.ready ? p.prior.infeasible ? 'NO VIABLE: mes anterior deficitario; no se recupera retroactivamente con ingresos posteriores.'
        : p.opening === null ? 'Continuidad pendiente: el mes anterior no tiene cierre válido.' : 'Costo comercial desconocido o incompatible; no se sustituye por cero.'
        : !source ? 'Falta un ancla financiera mensual compatible; no se presume ingreso cero.'
        : candidate! < 0n ? 'NO VIABLE: faltan ' + money(shortfall!) + ' MM$. Cierre candidato ' + money(candidate!) + '; no es stock final válido y no se aplica clamp.'
        : coveragePolicy ? 'Propuesta provisional: primero ingreso mínimo del mes; después ingreso adicional por cobertura futura de referencia. '
          + 'Mínimo atribuido ' + money(minimumAssigned.get(p.g.id)!) + '; adicional ' + money(assigned.get(p.g.id)! - minimumAssigned.get(p.g.id)!) + ' MM$. '
          + 'Los ingresos anteriores se arrastran como stock y reducen las necesidades posteriores; no se duplican recepciones. '
          + (p.target === null ? month === 12 ? 'Proyección posterior a diciembre pendiente; no se atribuye cobertura de 2027. ' : 'Sin trayectoria comercial completa o sin horizonte compatible para atribución adicional. ' : 'Referencia técnica de 30 días, no política empresarial aprobada. ')
          + (commercial?.allocations.find(g => g.id === p.g.id)?.evidence?.confidence === 'low' ? 'Confianza comercial baja; efecto de la atribución provisional identificado por separado. ' : '')
        : 'Atribución por necesidad mínima, no por participación de ventas. ' + (p.target === null && coverageDays ? 'No hay horizonte válido para el objetivo de 30 días; solo se aplica el mínimo.' : ''));
      previous.set(p.g.id, { closing, infeasible: p.directStock!==null?false:p.prior.infeasible || state === 'infeasible' });
      return { ...(constraint?{manualReceipts:receipts===null?null:manual?receipts:'0',automaticReceipts:receipts===null?null:manual?'0':receipts,
        receiptOperationId:manual?.operationId??constraint.genders.find(g=>g.gender===p.g.gender)?.operationId??null}:{}), id: p.g.id, gender: p.g.gender, type: p.g.type, month, opening: p.opening, receipts, adjustments, cost: p.cost,
        ...(independent?{stockOrigin:p.directStock!==null?'direct-conditioned' as const:'projected' as const,receiptOrigin:fixed.has(p.g.id)?'direct-conditioned' as const:receipts!==null?'projected' as const:'pending' as const}:{}),
        candidateClosing: candidate === null ? null : money(candidate), closing, shortfall: shortfall === null ? null : money(shortfall),
        ...(coveragePolicy ? { minimumAssigned: receipts === null ? null : money(minimumAssigned.get(p.g.id)??0n), additionalAssigned: receipts === null ? null : money((assigned.get(p.g.id)??0n) - (minimumAssigned.get(p.g.id)??0n)) } : {}),
        minimumNeed: p.need === null ? null : money(p.need), target: p.target === null ? null : money(p.target),
        targetGap: closing !== null && p.target !== null ? money(positive(p.target - q(closing))) : null, state, reason };
    });
    const monthState = rows.some(r => r.state === 'infeasible' || previous.get(r.id)!.infeasible) ? 'infeasible'
      : rows.some(r => r.state !== 'provisional') || reservations.some(r=>q(r.pending)>0n) ? 'incomplete' : 'provisional';
    const manualAssigned=total(rows.map(r=>r.manualReceipts===null||r.manualReceipts===undefined?0n:q(r.manualReceipts)));
    result.months.push({ ...(constraint?{manualAssigned:source?money(manualAssigned):null,
      automaticAssigned:source?money(total([...assigned.values()])-manualAssigned):null,
      reservedResidual:source?money(total(reservations.map(r=>q(r.pending)))):null,
      unreservedResidual:source?money(pools.find(p=>p.id==='unreserved')!.residual):null,genderReservations:reservations}:{}), month, budget: source ? money(source.value) : null, assigned: source ? money(total([...assigned.values()])) : null,
      ...(coveragePolicy ? { minimumAssigned: source ? money(total([...minimumAssigned.values()])) : null, additionalAssigned: source ? money(total([...assigned.values()]) - total([...minimumAssigned.values()])) : null } : {}),
      residual: residual === null ? null : money(residual), minimumNeed: money(minimum), shortfall: money(total(rows.map(r => r.shortfall === null ? 0n : q(r.shortfall)))),
      targetGap: money(total(rows.map(r => r.targetGap === null ? 0n : q(r.targetGap)))), origin: source?.origin ?? 'Sin ancla financiera compatible.',
      budgetQuantization: source?.quantization ?? '', state: monthState, rows });
  }
  result.state = result.months.some(m => m.state === 'infeasible') ? 'infeasible' : result.months.some(m => m.state === 'incomplete') ? 'incomplete' : 'provisional';
  return result;
}
/** A single bounded cache per full parent/revisions/scenario; navigation never enters its key. */
export function createReplenishmentCache() {
  const cache = new Map<string, JointReplenishment>();
  return { read(s: ObservedPlanningSnapshot, c: JointCommercialDistribution, a: ReceiptScenarioAnchor | null, options: ReplenishmentOptions) {
    try { compatible(s, c, options); } catch { return simulateJointReplenishment(s, c, a, options); }
    const key = JSON.stringify([s.revision, s.fetchedAt, c.revision, c.months, a, options.scenario, options.allocationPolicy === 'future-coverage' ? FUTURE_INVENTORY_POLICY.referenceDays : options.coverageDays ?? 0, ...(options.allocationPolicy ? [options.allocationPolicy] : []), ...(options.receiptConstraints ? [options.receiptConstraints] : [])]);
    const held = cache.get(key); if (held) return held;
    const result = simulateJointReplenishment(s, c, a, options);
    if (cache.size >= 20) cache.delete(cache.keys().next().value!);
    cache.set(key, result); return result;
  } };
}
