import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { selectV2CommercialMonths } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2';
import { hasPublishedReceiptZero } from './original-receipt-evidence';
import { observedPlanningSnapshotRevision } from './observed-inventory-planning';
import type { ToolboxSalesResponse } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import type { InventoryMonth } from './demo-data';
import type { CalendarScenarioMonth } from './scenario-year';
import type { JointCommercialDistribution } from './intermediate-commercial-distribution';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { MonthlyGridRow } from './monthly-planning-grid';

/** Presentation metadata only; never marks an entire mixed column as an observed fact. */
export interface MonthlyColumnProvenance {
  kind: 'actual' | 'historical' | 'mixed' | 'projected' | 'pending';
  label: 'REAL' | 'Histórico' | 'Mixto' | 'Proyectado' | 'Pendiente';
  description: string;
  historicalConcepts: readonly string[];
}
const pending = (): MonthlyColumnProvenance => ({ kind: 'pending', label: 'Pendiente',
  description: 'Procedencia del período pendiente: faltan fuentes compatibles. No equivale a cero ni a un mes REAL.', historicalConcepts: [] });
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const count = (n:unknown):n is number => finite(n) && Number.isSafeInteger(n) && n>=0;
const near = (a: number | null | undefined, b: number | null | undefined) => finite(a) && finite(b)
  && Math.abs(a - b) <= Number.EPSILON * 64 * Math.max(1, Math.abs(a), Math.abs(b));
const commercialIds = ['sales', 'cost', 'margin'];
const financialIds = ['opening', 'receipts', 'adjustments', 'closing'];
const financialTable = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO';

/** Read the chosen source and displayed calendar; do not infer REAL from a date or a prose origin. */
export function generalMonthProvenance(input: {
  scope?: {brand: string; className: string; year: number}; rows: readonly CalendarScenarioMonth[];
  history: readonly InventoryMonth[]; commercial?: ToolboxSalesResponse | null;
}): Map<number, MonthlyColumnProvenance> {
  const result = new Map<number, MonthlyColumnProvenance>(), {scope, rows, history} = input;
  if (!scope || scope.year !== 2026) return result;
  const commercial = selectV2CommercialMonths(input.commercial ?? null, scope);
  for (const row of rows) {
    const own = rows.filter(r => r.year === scope.year && r.month === row.month);
    if (own.length !== 1 || row.year !== scope.year) { result.set(row.month, pending()); continue; }
    const originals = history.filter(r => r.year === scope.year && r.month === row.month), h = originals[0];
    const e = h?.daysEvidence, receipt = h?.receiptZeroEvidence;
    const original = originals.length === 1 && h?.source === 'bigquery' && h.quality === 'observed'
      && e?.table === financialTable && !!e.version && Number(e.version) > 0 && e.records > 0
      && e.collectionsUnique && e.segmentsComplete && e.closingNullRows === 0;
    const receiptKnown = !!receipt && receipt.table === e?.table && receipt.version === e.version
      && count(receipt.records) && receipt.records > 0 && h.collections === receipt.records && h.receiptsEvidence === receipt.nonzeroRows
      && (h.receipts === 0 ? hasPublishedReceiptZero(h) : finite(h.receipts) && h.receipts > 0 && count(receipt.nonzeroRows) && receipt.nonzeroRows > 0)
      && receipt.year === row.year && receipt.month === row.month && receipt.records === e.records
      && receipt.collectionsUnique && receipt.nullRows === 0 && count(receipt.zeroRows) && count(receipt.nonzeroRows) && receipt.zeroRows + receipt.nonzeroRows === receipt.records;
    const financialHistorical = original && receiptKnown && row.readOnly === true && row.phase === 'bridge'
      && near(row.opening, h.opening) && near(row.closing, h.closing) && near(row.receipts, h.receipts)
      && finite(row.adjustments) && finite(row.cost);
    const projected = !row.readOnly && (row.phase === 'projection' || row.phase === 'bridge');
    const chosen = commercial.find(c => c.month === row.month);
    const paired = chosen?.status === 'available' && near(row.sales, chosen.sales) && near(row.cost, chosen.cost);
    const actualCommercial = paired && chosen?.origin === 'REAL';
    const concepts = [...(actualCommercial ? commercialIds : []), ...(financialHistorical ? financialIds : [])];
    if (financialHistorical && actualCommercial) result.set(row.month, {kind:'actual', label:'REAL', historicalConcepts:concepts,
      description:'Fuentes comerciales REAL y saldos históricos originales compatibles. Los ajustes son residuales calculados; la etiqueta no certifica un cierre operacional.'});
    else if (actualCommercial || financialHistorical) result.set(row.month, {kind:'mixed', label:'Mixto', historicalConcepts:concepts,
      description:actualCommercial ? 'Comercial REAL agregado. El flujo de inventario sigue proyectado o pendiente; cada celda conserva su procedencia.'
        : 'Saldos históricos compatibles; la referencia comercial de la columna no está validada como REAL.'});
    else if (projected) result.set(row.month, {kind:'projected', label:'Proyectado', historicalConcepts:[],
      description:'Flujo de inventario proyectado y referencias comerciales estimadas o pendientes. No son recepciones confirmadas.'});
    else result.set(row.month, pending());
  }
  return result;
}

/** Existing validated reconstruction and prospective contracts own the period boundary. */
export function intermediateMonthProvenance(scope:GtcHistoryFilters, snapshot:ObservedPlanningSnapshot|null,
  commercial:JointCommercialDistribution|null, rows:readonly MonthlyGridRow[]):Map<number,MonthlyColumnProvenance> {
  const result = new Map<number,MonthlyColumnProvenance>();
  if(scope.year!==2026) return result;
  const compatible = snapshot && snapshot.brand===scope.brand && snapshot.className===scope.className && snapshot.year===scope.year
    && snapshot.revision===observedPlanningSnapshotRevision(snapshot)
    && snapshot.study.input.context.financialRevision===snapshot.sources.financial.version
    && snapshot.study.input.context.commercialRevision===snapshot.sources.commercial.version;
  const distribution = compatible && commercial && commercial.brand===scope.brand && commercial.className===scope.className
    && commercial.year===scope.year ? commercial : null;
  const selected = compatible ? snapshot.study.input.composition.groups.filter(g => JSON.stringify(g.gender)===scope.gender
    && (scope.type===GTC_ALL || JSON.stringify(g.type)===scope.type)) : [];
  const present = (id:string, index:number) => { const cell=rows.find(r=>r.id===id)?.cells[index]; return cell?.kind==='value' && finite(cell.value); };
  for(let index=0;index<12;index++) {
    const month=index+1, models=compatible?snapshot.study.reconstruction.rows.filter(r=>r.month===month&&selected.some(g=>g.id===r.groupId)):[];
    const inputs=compatible?snapshot.study.input.months.filter(m=>m.month===month):[], input=inputs[0];
    const historical = compatible && selected.length>0 && inputs.length===1 && input.coverage==='complete'
      && input.financialRevision===snapshot.sources.financial.version && input.commercialRevision===snapshot.sources.commercial.version
      && ['feasible','unreconciled'].includes(snapshot.study.reconstruction.status)
      && models.length===selected.length && new Set(models.map(r=>r.groupId)).size===models.length
      && financialIds.every(id=>present(id,index));
    const points=distribution?.months.filter(m=>m.month===month)??[], point=points.length===1?points[0]:null;
    const concepts=rows.filter(r=>{const c=r.cells[index];return c?.kind==='value'&&finite(c.value)&&c.availability==='observed'&&commercialIds.includes(r.id);}).map(r=>r.id);
    if(historical) result.set(month,{kind:'historical',label:'Histórico',historicalConcepts:[...concepts,...financialIds],
      description:'Período histórico con movimientos comerciales registrados e inventario GT reconstruido provisionalmente. No es inventario físico certificado; se mantienen las limitaciones de cada celda.'});
    else if(distribution?.projection && month>distribution.projection.cutoffMonth) result.set(month,{kind:'projected',label:'Proyectado',historicalConcepts:[],
      description:point?.mode==='estimated'&&point.origin==='REAL'
        ? 'Desglose GT estimado desde comercial REAL agregado; flujo de inventario proyectado. No son movimientos GT observados.'
        : 'Período prospectivo según el escenario vigente. Referencias comerciales y flujo de inventario estimados o pendientes.'});
    else result.set(month,pending());
  }
  return result;
}
