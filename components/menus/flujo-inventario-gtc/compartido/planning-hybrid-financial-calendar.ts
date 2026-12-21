import { simulateInventory, calculateInventoryAdjustment } from './projection-model';
import { scenarioYearMonths } from './scenario-year';
import { inventoryMoney, inventoryUnits, quantizeInventorySource } from './inventory-distribution-money';
import { HYBRID_RECONCILED_RECEIPT_METHOD } from './planning-hybrid-financial-preparation';
import { selectV2CommercialMonths } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2';
import type { ScenarioReadonly } from './planning-scenario-model';
import type { ScenarioMonth } from './projection-model';
import type { ScenarioInventorySource } from './planning-scenario-inventory-model';
import type { HistoricalRatioInputs } from './general-historical-ratios';
import { hybridStockDecisions } from './planning-hybrid-stocks';
import type { HybridStockDecision } from './planning-hybrid-stocks';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import type { FrozenPlanningScenario, ScenarioScope } from './planning-scenario-model';

/** Shared UI/reducer protection; source-backed receipts are never manual distribution targets. */
export function hybridDirectReceiptProtected(s:ScenarioReadonly<FrozenPlanningScenario>,scope:ScenarioScope,month:number):boolean {
  const inventory=s.inventory;
  if(!inventory?.originals.distribution.independentInventory)return false;
  if(scope.kind==='general')return hybridFinancialCalendarActive(inventory.source.hybridFinancialPreparation)
    &&month<=(inventory.source.hybridFinancialPreparation.effectiveGeneralAnchorMonth??0);
  const historical=inventory.source.snapshot.hybridReceipts?.decisions.find(p=>p.month===month);
  if(historical?.accepted&&Object.keys(historical.direct).some(id=>{const [gender,type]=JSON.parse(id);return gender===scope.gender&&(scope.kind==='gender'||type===scope.type);}))return true;
  return inventory.originals.distribution.months.find(m=>m.month===month)?.rows.some(r=>r.gender===scope.gender
    &&(scope.kind==='gender'||r.type===scope.type)&&r.receiptOrigin==='direct-conditioned')??false;
}

/** Old saved snapshots keep their original interpretation; only newly prepared sources opt in. */
export const hybridInventoryCalendarActive=(s:ObservedPlanningSnapshot|null|undefined)=>s?.hybridStocks?.calendar==='independent-tbx-calendar-v1';
const stockCalendars=new WeakMap<object,ReadonlyMap<string,HybridStockDecision>>();
export function hybridInventoryStockCalendar(s:ObservedPlanningSnapshot):ReadonlyMap<string,HybridStockDecision>|null {
  if(!hybridInventoryCalendarActive(s))return null;
  const immutable=Object.isFrozen(s)&&Object.isFrozen(s.hybridStocks!.source.table.rows),held=immutable?stockCalendars.get(s):null;
  if(held)return held;
  const decisions=hybridStockDecisions(s,s.hybridStocks!.source,true);
  // A rejected historical trajectory must not be resurrected by the independent future selector.
  for(const old of s.hybridStocks!.decisions){const at=decisions.findIndex(p=>p.year===old.year&&p.month===old.month&&p.groupId===old.groupId);if(at>=0)decisions[at]=old;}
  const result=new Map(decisions.map(p=>[JSON.stringify([p.year,p.month,p.groupId]),p]));
  if(immutable)stockCalendars.set(s,result);
  return result;
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const ledger = (v: number) => inventoryUnits(quantizeInventorySource(v, 9).value, 9);
const near = (a: number, b: number) => Math.abs(a - b) <= Number.EPSILON * 8 * Math.max(1, Math.abs(a), Math.abs(b));
export const hybridFinancialCalendarActive = <T extends { readonly identity: { readonly model: string };
  readonly publication: { readonly state: string; readonly candidateApplied: boolean } }>(p: T | undefined): p is T =>
  p?.identity.model === 'hybrid' && p.publication.state === 'dynamic-anchor-active' && p.publication.candidateApplied === true;

/** Stages 3–4 reuse the original simulator and forecast. A published balance never certifies its unknown movements. */
export function activateHybridGeneralCalendar(source: ScenarioInventorySource, original: readonly ScenarioMonth[]) {
  const preparation = source.hybridFinancialPreparation, anchor = preparation?.proposedGeneralAnchor;
  if (!preparation || preparation.identity.model !== 'hybrid' || !preparation.identity.permissionScope
    || !anchor || preparation.effectiveGeneralAnchorMonth === null) return null;
  if (anchor.month < preparation.effectiveGeneralAnchorMonth || anchor.year !== preparation.context.year
    || anchor.revision !== preparation.revisions.financial || anchor.table !== source.snapshot.sources.financial.table
    || anchor.condition !== 'published-compatible-candidate') return null;
  const available = preparation.scopes.find(p => p.scope.kind === 'general');
  const published = source.history.filter(p => p.year === anchor.year && p.month === anchor.month
    && p.source === 'bigquery' && p.quality === 'observed');
  if (!available || published.length !== 1 || ledger(published[0].closing) !== ledger(anchor.closing)) return null;
  const inputs = structuredClone(source.generalInputs);
  inputs.startAfter = { year: anchor.year, month: anchor.month };
  // Newly backed receipts retain their own availability even when the stock cutoff is earlier.
  for (const m of available.months) if (m.month > anchor.month && m.historicalReceipts.state === 'available')
    inputs.receipts[anchor.year + '-' + m.month] = m.historicalReceipts.value;
  const context = { ...source.generalContext, base: structuredClone(published[0]) };
  const simulated = simulateInventory(context, inputs);
  const reconciledReceipts = new Map<number, string>();
  const rows = scenarioYearMonths(simulated.months, source.history, anchor.year,
    inputs.sourcedSales, inputs.sourcedCosts, inputs.sourcedMargins, true).map(row => {
    const facts = available.months.find(p => p.month === row.month)!;
    if (row.month > anchor.month) return { ...row,
      sourceLabel: 'Trayectoria estimada desde el cierre publicado condicionado de ' + anchor.month + '/' + anchor.year + '. No es inventario observado.',
      receiptsOrigin: facts.historicalReceipts.state === 'available' ? facts.historicalReceipts.provenance : row.receiptsOrigin };
    const publishedStock = facts.directStock.state === 'available' && finite(facts.directStock.value);
    const previous = original.find(p => p.month === row.month);
    // Do not relabel an unverifiable old stock as a new published balance.
    const closing = publishedStock ? facts.directStock.value : previous?.closing ?? null;
    const opening = publishedStock ? row.opening : previous?.opening ?? null;
    let receipts = facts.historicalReceipts.state === 'available' ? facts.historicalReceipts.value : null;
    let adjustments = calculateInventoryAdjustment(closing, opening, receipts, row.cost);
    // Invert the existing inventory equation only for a validated published balance.
    // Missing movements remain unknown observations: this is an explicitly conditional estimate.
    if (publishedStock && receipts === null && adjustments === null && finite(opening) && opening >= 0
      && (facts.commercial.state === 'available' || facts.commercial.state === 'partial') && facts.commercial.origin === 'REAL'
      && finite(row.cost) && row.cost >= 0 && finite(facts.commercial.cost) && ledger(row.cost) === ledger(facts.commercial.cost)) {
      const candidate = calculateInventoryAdjustment(closing, opening, 0, row.cost);
      if (finite(candidate) && candidate >= 0) {
        receipts = Number(inventoryMoney(ledger(candidate), 9));
        adjustments = 0;
        reconciledReceipts.set(row.month, 'Ingreso ESTIMADO POR CONCILIACIÓN: cierre publicado − apertura + costo REAL, '
          + 'bajo el supuesto explícito de ajustes cero; no es una recepción REAL ni un ajuste observado. '
          + 'Fuente ' + anchor.table + ' · revisión ' + anchor.revision + '. '
          + 'No se distribuye a Género/Tipo. Los ingresos históricos respaldados tienen prioridad al actualizar los originales.');
      }
    }
    // Preserve original historical evidence, including the full published-zero certificate.
    if(row.month<=preparation.effectiveGeneralAnchorMonth!&&previous?.readOnly&&publishedStock
      &&previous.opening===opening&&previous.closing===closing&&previous.receipts===receipts&&previous.adjustments===adjustments
      &&previous.sales===row.sales&&previous.cost===row.cost&&previous.margin===row.margin)return structuredClone(previous);
    const sourceLabel = row.month === anchor.month ? anchor.provenance : row.sourceLabel;
    return { ...row, opening, closing, receipts, adjustments, sourceLabel,
      receiptsOrigin: reconciledReceipts.get(row.month) ?? (receipts === null ? 'Pendiente: no hay evidencia financiera de ingresos históricos; no equivale a cero.' : facts.historicalReceipts.provenance),
      missing: [...row.missing, ...(receipts === null ? ['ingresos históricos no respaldados', 'ajuste histórico no determinable'] : [])] };
  });
  // A new anchor cannot publish a newly infeasible path. Missing inputs remain pending, not fabricated.
  if (rows.some(r => r.month > anchor.month && r.closing !== null && r.closing < 0)) {
    preparation.publication.blockers.push({ code: 'financial-cut-incompatible', reason: 'El cierre candidato produce stock futuro negativo; se conserva la trayectoria anterior.' });
    return null;
  }
  source.generalContext = context; source.generalInputs = inputs;
  preparation.effectiveGeneralAnchorMonth = anchor.month;
  preparation.publication = { state: 'dynamic-anchor-active', candidateApplied: true, blockers: [] };
  for (const m of available.months) {
    const r = rows.find(p => p.month === m.month)!;
    const update = (value: number | null, origin: 'observed' | 'estimated' | 'projected' | 'pending', provenance: string) =>
      ({ value, state: value === null ? 'absent' as const : 'available' as const, origin: value === null ? 'pending' as const : origin, provenance });
    const historical = m.month <= anchor.month;
    m.effectiveOpening = update(r.opening, historical ? 'observed' : 'projected', r.sourceLabel ?? m.effectiveOpening.provenance);
    m.effectiveClosing = update(r.closing, historical ? 'observed' : 'projected', r.sourceLabel ?? m.effectiveClosing.provenance);
    m.effectiveReceipts = { ...update(r.receipts, m.historicalReceipts.state === 'available' ? 'observed' : 'estimated', r.receiptsOrigin),
      ...(reconciledReceipts.has(m.month) ? { estimationMethod: HYBRID_RECONCILED_RECEIPT_METHOD } : {}) };
  }
  return rows;
}

/** Stock validation consumes only balances and their own continuity, independently of unknown past receipts. */
function selectHybridGeneralStocks(input: ScenarioReadonly<HistoricalRatioInputs>, publishedClosingOnly: boolean): Array<{ year: number; month: number; closing: number | null }> | null {
  const p = input.hybridFinancialPreparation, scope = input.scope;
  if (!hybridFinancialCalendarActive(p) || !scope) return null;
  if (p.context.brand !== scope.brand || p.context.className !== scope.className || p.context.year !== scope.year
    || p.revisions.commercial !== input.commercial?.cacheVersion || !p.identity.permissionScope) return null;
  const facts = p.scopes.find(s => s.scope.kind === 'general');
  if (!facts || !p.proposedGeneralAnchor || p.effectiveGeneralAnchorMonth !== p.proposedGeneralAnchor.month) return null;
  const commercial = selectV2CommercialMonths(input.commercial as HistoricalRatioInputs['commercial'] ?? null,scope);
  let previous: number | null = null;
  return facts.months.map(fact => {
    const own = input.rows.filter(r => r.year === scope.year && r.month === fact.month), row = own[0];
    const observed = input.history.filter(r => r.year === scope.year && r.month === fact.month && r.source === 'bigquery' && r.quality === 'observed');
    const h = observed[0], e = h?.daysEvidence;
    const published = own.length === 1 && !!row?.readOnly && observed.length === 1
      && (publishedClosingOnly || fact.directStock.state === 'available' && finite(fact.directStock.value) && finite(row?.closing) && ledger(row.closing) === ledger(fact.directStock.value))
      && finite(row.closing) && row.closing >= 0 && finite(h.closing) && ledger(row.closing) === ledger(h.closing)
      && h.financialDays?.scopes.length === 1 && h.financialDays.scopes[0] === scope.brand + '/' + scope.className
      && e?.table === p.proposedGeneralAnchor!.table && e.version === String(Date.parse(p.revisions.financial))
      && Number.isSafeInteger(e.records) && e.records > 0 && e.records === h.collections && e.collectionsUnique && e.segmentsComplete && e.closingNullRows === 0;
    const projected = own.length === 1 && row && !row.readOnly && row.phase === 'projection' && previous !== null
      && commercial.find(p=>p.month===fact.month)?.status === 'available'
      && finite(row.opening) && near(row.opening, previous) && finite(row.receipts) && row.receipts >= 0
      && finite(row.cost) && row.cost >= 0 && row.adjustments === 0 && finite(row.closing) && row.closing >= 0
      && near(row.closing, row.opening + row.receipts - row.cost)
      && fact.month > p.effectiveGeneralAnchorMonth!;
    previous = published || projected ? row.closing : null;
    return { year: scope.year, month: fact.month, closing: previous };
  });
}

/** Flow indicators keep their existing continuity requirements. */
export function hybridGeneralStocks(input: ScenarioReadonly<HistoricalRatioInputs>) {
  return selectHybridGeneralStocks(input, false);
}
/** GMROI consumes observed monthly closings, not the preceding opening or unknown movements.
 * The same context/revision/collection/null checks and future continuity still apply.
 * Opening gaps remain in the preparation and are never corrected or allocated here. */
export function hybridGeneralGmroiStocks(input: ScenarioReadonly<HistoricalRatioInputs>) {
  return selectHybridGeneralStocks(input, true);
}
