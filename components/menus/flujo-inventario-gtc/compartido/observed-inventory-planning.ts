import { validateFinancialSourceQuantization } from './inventory-source-quantization';
import type { FinancialSourceQuantization } from './inventory-source-quantization';
import type { CommercialReference } from './intermediate-commercial-distribution';
import type { ObservedInventoryMonth } from './observed-inventory-distribution';
import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { buildGtcHistoryMonths, gtcHistoryTotals } from './gtc-history-model';
import { inventoryUnits, quantizeInventorySource } from './inventory-distribution-money';
import type { GtcHistoryFilters, GtcHistoryResponse, GtcHistoryQueryRow } from './gtc-history-model';
import type { InventoryStudy } from './observed-inventory-source-adapter';
import type { SegmentCommercial, SegmentSource } from './segment-reconstruction-2026';
import { HYBRID_RECEIPTS_METHOD, validateHybridReceiptFrame, hybridReceiptIdentity } from './planning-hybrid-receipts';
import type { HybridReceiptFrame } from './planning-hybrid-receipts';

import { HYBRID_STOCK_METHOD, hybridStockIdentity, validateHybridStockFrame } from './planning-hybrid-stocks';
import type { HybridStockFrame } from './planning-hybrid-stocks';

export const OBSERVED_PLANNING_METHOD = 'h4.2c-matched-retrospective-v1';
export const OBSERVED_PLANNING_SOURCES = ['financial','original','commercial','commercialBusiness'] as const;
export interface ObservedPlanningSnapshot {
  schemaVersion:1;kind:'observed-inventory-planning-2026'|'hybrid-inventory-planning-2026';source:'bigquery';method:typeof OBSERVED_PLANNING_METHOD|typeof HYBRID_RECEIPTS_METHOD|typeof HYBRID_STOCK_METHOD;
  hybridReceipts?:HybridReceiptFrame;
  hybridStocks?:HybridStockFrame;
  brand:string;className:string;year:2026;revision:string;fetchedAt:string;checkedAt:string;expiresAt:string;
  sources:Record<string,SegmentSource>;
  study:Pick<InventoryStudy,'input'|'reconstruction'|'coverage'|'technical'|'validation'|'financialDiagnostics'|'stockContrasts'>&{financialQuantization?:FinancialSourceQuantization[]};
  commercial:SegmentCommercial[];commercialBusinesses:SegmentCommercial[];
  commercialReference?:CommercialReference;
}
export function observedPlanningScope(scope:GtcHistoryFilters):boolean {
  return scope.year===2026&&!scope.brand.startsWith('__')&&!scope.className.startsWith('__')&&scope.collection===GTC_ALL&&scope.gender!==GTC_ALL;
}
export function observedPlanningKey(scope:Pick<GtcHistoryFilters,'brand'|'className'|'year'>,revision:string|number=0):string {
  return JSON.stringify([scope.brand,scope.className,scope.year,revision]);
}
export function observedPlanningRevision(sources:Record<string,SegmentSource>):string {
  return JSON.stringify([OBSERVED_PLANNING_METHOD,...OBSERVED_PLANNING_SOURCES.map(key=>[key,sources[key]?.table,sources[key]?.version])]);
}
/** Expected content identity for ordinary originals and the explicitly derived Hybrid frame. */
export function observedPlanningSnapshotRevision(snapshot:ObservedPlanningSnapshot):string {
  if(snapshot.kind==='hybrid-inventory-planning-2026'&&snapshot.method===HYBRID_STOCK_METHOD&&snapshot.hybridStocks)
    return JSON.stringify([HYBRID_STOCK_METHOD,snapshot.hybridStocks.base.revision,hybridStockIdentity(snapshot.hybridStocks.source),...(snapshot.hybridStocks.calendar?[snapshot.hybridStocks.calendar]:[])]);
  return snapshot.kind==='hybrid-inventory-planning-2026'&&snapshot.method===HYBRID_RECEIPTS_METHOD&&snapshot.hybridReceipts
    ?JSON.stringify([HYBRID_RECEIPTS_METHOD,snapshot.hybridReceipts.base.revision,hybridReceiptIdentity(snapshot.hybridReceipts.source)])
    :observedPlanningRevision(snapshot.sources);
}
// Content proofs never authorize a reader or replace its context/revision/freshness checks.
// Only frozen plain data can retain a proof: a frozen root with mutable children is insufficient.
const validatedImmutableSnapshots = new WeakSet<object>();
function immutableObservedData(value: object, freeze: boolean): boolean {
  const visited = new WeakSet<object>(), nodes: object[] = [], pending: unknown[] = [value];
  while (pending.length) {
    const current = pending.pop();
    if (typeof current === 'function') return false;
    if (current === null || typeof current !== 'object' || visited.has(current)) continue;
    visited.add(current);
    if (![Object.prototype, Array.prototype, null].includes(Object.getPrototypeOf(current))
      || !freeze && !Object.isFrozen(current)) return false;
    const descriptors = Object.getOwnPropertyDescriptors(current);
    for (const key of Reflect.ownKeys(descriptors)) {
      if (typeof key !== 'string') return false;
      const descriptor = descriptors[key];
      if (!('value' in descriptor)) return false;
      pending.push(descriptor.value);
    }
    nodes.push(current);
  }
  // Preflight the whole graph before freezing; accessors, Dates, Maps and Sets get no proof.
  if (freeze) for (let i = nodes.length - 1; i >= 0; i--) Object.freeze(nodes[i]);
  return true;
}
/** Reject foreign/stale/mixed payloads and any numerical result that violates the joint model. */
export function validateObservedPlanningSnapshot(value:unknown,scope:Pick<GtcHistoryFilters,'brand'|'className'|'year'>,now=Date.now()):ObservedPlanningSnapshot {
  if(!value||typeof value!=='object')throw Error('Respuesta de inventario no disponible.');
  const s=value as ObservedPlanningSnapshot;
  const hybrid=s.kind==='hybrid-inventory-planning-2026'&&(s.method===HYBRID_RECEIPTS_METHOD&&!s.hybridStocks||s.method===HYBRID_STOCK_METHOD&&!!s.hybridStocks)&&!!s.hybridReceipts;
  if(s.schemaVersion!==1||(!hybrid&&(s.kind!=='observed-inventory-planning-2026'||s.method!==OBSERVED_PLANNING_METHOD||!!s.hybridReceipts||!!s.hybridStocks))||s.source!=='bigquery'||s.brand!==scope.brand||s.className!==scope.className||s.year!==2026||scope.year!==2026)
    throw Error('La simulación no corresponde a Marca/Clase/Año.');
  const fetched=Date.parse(s.fetchedAt),checked=Date.parse(s.checkedAt),expires=Date.parse(s.expiresAt);
  if(![fetched,checked,expires].every(Number.isFinite)||fetched>checked||checked>now+60_000||expires<=now||expires>now+600_000)
    throw Error('El corte de inventario está vencido o no tiene una revisión compatible.');
  const names={financial:'TB_PLAN_FLUJO_INVENTARIO',original:'TB_INVENTARIO_HISTORICO',commercial:'TB_TBX_VENTA_TRX_INV_ERP_CL',commercialBusiness:'TB_TBX_VENTA_TRX_INV_ERP_CL'};
  if(!s.sources||OBSERVED_PLANNING_SOURCES.some(key=>s.sources[key]?.table!=='forus-analitica-test-datalake.silver.ft_cl_planificacion_'+names[key]||!Number.isFinite(Date.parse(s.sources[key].version)))
    ||s.sources.commercial.version!==s.sources.commercialBusiness.version||s.revision!==observedPlanningSnapshotRevision(s))throw Error('Identidad o versiones de fuentes incompatibles.');
  if (validatedImmutableSnapshots.has(s)) return s;
  if(hybrid){if(s.hybridStocks)validateHybridStockFrame(s,now);else validateHybridReceiptFrame(s,now);}
  validateObservedPlanningContent(s);
  if (Object.isFrozen(s) && immutableObservedData(s, false)) validatedImmutableSnapshots.add(s);
  return s;
}
/** Bind a validated original to immutable data without changing any amount or provenance. */
export function validateImmutableObservedPlanningSnapshot(value:unknown,scope:Pick<GtcHistoryFilters,'brand'|'className'|'year'>,now=Date.now()):ObservedPlanningSnapshot {
  const snapshot = validateObservedPlanningSnapshot(value, scope, now);
  if (!validatedImmutableSnapshots.has(snapshot) && immutableObservedData(snapshot, true))
    validatedImmutableSnapshots.add(snapshot);
  return snapshot;
}
/** Full financial validation. Cached only after the complete plain-data graph is immutable. */
function validateObservedPlanningContent(s:ObservedPlanningSnapshot):void {
  const x=s.study?.input,r=s.study?.reconstruction;
  if(x&&s.kind==='observed-inventory-planning-2026')validateFinancialSourceQuantization(x,s.study.financialQuantization);
  if(!x||!r||x.context.brand!==s.brand||x.context.className!==s.className||x.context.year!==2026||x.context.unit!=='MMCLP'||x.amountDecimals!==9
    ||x.context.financialRevision!==s.sources.financial.version||x.context.commercialRevision!==s.sources.commercial.version
    ||JSON.stringify(r.context)!==JSON.stringify(x.context)||r.scope!=='full-parent'||x.scope==='conditional-cohort'
    ||x.composition.method!=='matched-retrospective-pooled-costs'||!Array.isArray(x.months)||!Array.isArray(x.composition.groups)||!Array.isArray(r.rows)
    ||!s.study.coverage||!s.study.technical||!s.study.validation||!Array.isArray(s.commercial)||!Array.isArray(s.commercialBusinesses))throw Error('Contrato conjunto de inventario incompleto o incompatible.');
  if(s.commercial.some(c=>c.year!==2026||!Number.isInteger(c.month)||c.month<1||c.month>12)||s.commercialBusinesses.some(c=>c.year!==2026))throw Error('Períodos comerciales incompatibles.');
  const groups=x.composition.groups;
  if(new Set(groups.map(g=>g.id)).size!==groups.length||new Set(x.months.map(m=>m.month)).size!==x.months.length)throw Error('Grupos o períodos duplicados.');
  if(['feasible','unreconciled'].includes(r.status)) {
    const q=(v:number|string|null)=>inventoryUnits(v,9);
    if(x.composition.status!=='ready'||!groups.length||r.rows.length!==groups.length*x.months.length)throw Error('Cobertura conjunta incompleta.');
    for(let t=0;t<x.months.length;t++) {
      const m=x.months[t],rows=r.rows.filter(a=>a.month===m.month),control=r.controls.find(c=>c.month===m.month);
      if(m.month!==t+1||!control||rows.length!==groups.length||new Set(rows.map(a=>a.groupId)).size!==groups.length||rows.some(a=>!groups.some(g=>g.id===a.groupId)))throw Error('No hay continuidad mensual conjunta comprobable.');
      for(const row of rows) {
        const g=groups.find(g=>g.id===row.groupId)!,cost=m.costs.find((c:ObservedInventoryMonth['costs'][number])=>c.groupId===row.groupId);
        if(row.gender!==g.gender||row.type!==g.type||!cost||q(row.observedCost)!==q(cost.value)||q(row.opening)<0n||q(row.closing)<0n
          ||q(row.opening)+q(row.receipts)+q(row.adjustments)-q(row.observedCost)!==q(row.closing))throw Error('La simulación viola costos, identidad o inventario no negativo.');
        if(t&&r.rows.find(a=>a.month===m.month-1&&a.groupId===row.groupId)?.closing!==row.opening)throw Error('La continuidad de inventario cambió.');
        const recorded=s.commercial.filter(c=>c.month===m.month&&c.gender===row.gender&&c.type===row.type);
        if(cost.evidence==='source-zero-provisional') {
          if(recorded.length||q(cost.value)!==0n||!s.study.coverage.cells.some(c=>c.month===m.month&&c.groupId===row.groupId&&c.kind==='source-audited-zero')
            ||!s.study.coverage.audit.periods.some(p=>p.year===2026&&p.month===m.month&&p.state==='passed'))throw Error('Cero provisional sin control de extracción compatible.');
        } else if(cost.evidence==='observed') {
          if(!recorded.length||recorded.some(c=>c.cost===null||c.invalidCost>0)||recorded.reduce((n,c)=>n+q(quantizeInventorySource(c.cost!,9).value),0n)!==q(cost.value))throw Error('El costo observado no coincide con la misma extracción.');
        } else if(cost.evidence!=='certified-zero'||q(cost.value)!==0n)throw Error('Procedencia comercial no utilizable.');
      }
      for(const field of ['opening','receipts','adjustments','observedCost','closing'] as const)
        if(rows.reduce((n,a)=>n+q(a[field]),0n)!==q(control[field]))throw Error('Los grupos no conservan el total modelado.');
      if(control.publishedClosing!==null&&(control.difference===null||q(control.difference)!==q(control.publishedClosing)-q(control.closing)))throw Error('La diferencia con el saldo publicado fue alterada.');
      if(m.financialCost!==null&&(control.commercialMinusFinancialCost===null||q(control.commercialMinusFinancialCost)!==q(control.observedCost)-q(m.financialCost)))throw Error('La diferencia de costos entre fuentes fue alterada.');
      if(q(control.receipts)!==q(m.receipts)||q(control.adjustments)!==q(m.adjustments)||q(control.observedCost)!==q(m.parentObservedCost)||(t===0&&q(control.opening)!==q(x.opening)))throw Error('Los totales financieros originales cambiaron.');
    }
  } else if(!['incomplete-data','infeasible','invalid-input'].includes(r.status))throw Error('Estado financiero no reconocido.');
}
/** Same historical aggregation contract and original source amounts; never allocate or forecast commercial sales. */
export function observedPlanningHistory(s:ObservedPlanningSnapshot,scope:GtcHistoryFilters,business?:string|null):GtcHistoryResponse {
  if(s.brand!==scope.brand||s.className!==scope.className||scope.year!==2026||scope.collection!==GTC_ALL)throw Error('Contexto comercial incompatible.');
  const matches=(v:string|null,filter:string)=>filter===GTC_ALL||JSON.stringify(v)===filter;
  const source=business===undefined?s.commercial:s.commercialBusinesses.filter(r=>(r.business??null)===business);
  const selected=source.filter(r=>matches(r.gender,scope.gender)&&matches(r.type,scope.type));
  const raw:GtcHistoryQueryRow[]=[];
  for(let month=1;month<=12;month++) {
    const rows=selected.filter(r=>r.month===month);if(!rows.length)continue;
    const sum=(field:'sales'|'cost'|'units')=>rows.some(r=>r[field]===null||!Number.isFinite(r[field]))?null:rows.reduce((n,r)=>n+r[field]!,0)*(field==='units'?1:1e6);
    raw.push({year:2026,month,records:rows.reduce((n,r)=>n+r.records,0),sales:sum('sales'),cost:sum('cost'),units:sum('units'),invalidSales:rows.reduce((n,r)=>n+r.invalidSales,0),invalidCost:rows.reduce((n,r)=>n+r.invalidCost,0),invalidUnits:rows.reduce((n,r)=>n+r.invalidUnits,0)});
  }
  const rows=buildGtcHistoryMonths(scope,raw);
  return {source:'bigquery',table:s.sources.commercial.table,filters:{...scope},rows,totals:gtcHistoryTotals(rows),monthsWithRecords:rows.filter(r=>r.present).map(r=>r.month),monthsWithoutRecords:rows.filter(r=>!r.present).map(r=>r.month),
    warnings:['Movimientos registrados del mismo corte utilizado por la simulación; no certifica inventario físico ni cierre de carga operacional.'],sourceModifiedAt:s.sources.commercial.version,snapshotTime:s.fetchedAt,fetchedAt:s.fetchedAt,expiresAt:s.expiresAt,estimatedBytes:0,billedBytes:0};
}
