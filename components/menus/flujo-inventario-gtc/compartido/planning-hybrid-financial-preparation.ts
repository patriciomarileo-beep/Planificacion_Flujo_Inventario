import { hybridInventoryStockCalendar, hybridInventoryCalendarActive } from './planning-hybrid-financial-calendar';
import type { JointReplenishment } from './intermediate-replenishment';
import { selectV2CommercialMonths } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2';
import { hasPublishedReceiptZero } from './original-receipt-evidence';
import { inventoryMoney, inventoryUnits, quantizeInventorySource } from './inventory-distribution-money';
import { scenarioAssert } from './planning-scenario-model';
import type { FrozenPlanningScenario, ScenarioScope } from './planning-scenario-model';
import type { ToolboxSalesResponse } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import type { ScenarioInventoryScope, ScenarioInventorySource } from './planning-scenario-inventory-model';
import type { InventoryMonth } from './demo-data';
import type { ScenarioMonth } from './projection-model';
import type { HybridAvailabilityState } from './planning-hybrid-inventory-sources';

type Origin = 'observed' | 'direct-conditioned' | 'reconstructed' | 'estimated' | 'projected' | 'pending';
export const HYBRID_RECONCILED_RECEIPT_METHOD = 'inventory-reconciliation-zero-adjustment-v1';
export interface HybridAvailableMetric {
  value: number | null;
  state: HybridAvailabilityState;
  origin: Origin;
  provenance: string;
  estimationMethod?: typeof HYBRID_RECONCILED_RECEIPT_METHOD;
}
export interface HybridFinancialScopeAvailability {
  id: string;
  scope: ScenarioScope;
  months: Array<{
    month: number;
    commercial: { sales: number | null; cost: number | null; margin: number | null; origin: 'REAL' | 'FORECAST' | 'ESTIMATED' | null; state: HybridAvailabilityState; provenance: string };
    historicalReceipts: HybridAvailableMetric;
    directStock: HybridAvailableMetric;
    effectiveOpening: HybridAvailableMetric;
    effectiveReceipts: HybridAvailableMetric;
    effectiveClosing: HybridAvailableMetric;
  }>;
  lastCommercialRealMonth: number | null;
  lastHistoricalReceiptMonth: number | null;
  lastDirectStockMonth: number | null;
}
export interface HybridPublishedStockAnchor {
  year: number;
  month: number;
  closing: number;
  nextOpening: { year: number; month: number; value: number };
  table: string;
  revision: string;
  records: number;
  condition: 'published-compatible-candidate';
  financialCertification: 'pending';
  provenance: string;
}
export interface HybridFinancialPreparation {
  method: 'hybrid-financial-availability-preparation-v1';
  context: { brand: string; className: string; year: number };
  identity: { model: 'hybrid'; permissionScope: string };
  revisions: { history: string; financial: string; commercial: string; receipts: string; stock: string };
  scopes: HybridFinancialScopeAvailability[];
  effectiveGeneralAnchorMonth: number | null;
  proposedGeneralAnchor: HybridPublishedStockAnchor | null;
  publication: {
    state: 'original-retained' | 'dynamic-anchor-active';
    candidateApplied: boolean;
    blockers: Array<{ code: 'inventory-cut-contract' | 'indicator-cut-contract' | 'financial-cut-incompatible'; reason: string }>;
  };
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const monthRange = Array.from({ length: 12 }, (_, i) => i + 1);
const last = (months: number[]) => months.length ? Math.max(...months) : null;
const ledger = (v: number) => inventoryUnits(quantizeInventorySource(v, 9).value, 9);
const metric = (value: unknown, origin: Origin, provenance: string, partial = false): HybridAvailableMetric => ({
  value: finite(value) ? value : null, state: !finite(value) ? 'absent' : partial ? 'partial' : 'available',
  origin: finite(value) ? origin : 'pending', provenance,
});

/** Availability and an unpublished anchor proposal only. No source queries, edits, allocation or indicator calculation. */
export function prepareHybridFinancialAvailability(original: FrozenPlanningScenario, source: ScenarioInventorySource,
  scopes: readonly ScenarioInventoryScope[], general: readonly ScenarioMonth[],distribution?:JointReplenishment): HybridFinancialPreparation | null {
  const snapshot = source.snapshot, receipts = snapshot.hybridReceipts, stocks = snapshot.hybridStocks;
  if (!receipts || !stocks) return null;
  const context = original.identity, identity = receipts.source.identity;
  scenarioAssert(identity.model === 'hybrid' && stocks.source.identity.model === 'hybrid'
    && stocks.source.identity.permissionScope === identity.permissionScope && Boolean(identity.permissionScope),
  'hybrid-preparation-permissions', 'Las fuentes preparadas no pertenecen a los mismos permisos híbridos.');
  for (const s of [snapshot, receipts.source.context, stocks.source.context]) scenarioAssert(
    s.brand === context.brand && s.className === context.className && s.year === context.year,
    'hybrid-preparation-context', 'Las fuentes preparadas no corresponden al contexto financiero.');
  const sourceModifiedAt = source.anchor.sourceModifiedAt, historyVersion = source.anchor.historyVersion;
  scenarioAssert(sourceModifiedAt === snapshot.sources.financial.version && Boolean(historyVersion)
    && Number.isFinite(Date.parse(sourceModifiedAt ?? '')),
    'hybrid-preparation-revision', 'La revisión financiera preparada no corresponde a los originales.');
  const commercial = structuredClone(original.originals.totals) as ToolboxSalesResponse | null;
  const decisions = selectV2CommercialMonths(commercial, context);
  const originalHistory = source.history.filter(r => r.year === context.year && r.source === 'bigquery');
  const history = new Map(monthRange.map(month => [month, originalHistory.filter(r => r.month === month)]));
  const records = (month: number) => history.get(month) ?? [];
  const row = (month: number) => records(month).length === 1 ? records(month)[0] : undefined;
  const expectedVersion = String(Date.parse(sourceModifiedAt!));
  const evidence = (h: InventoryMonth | undefined) => Boolean(h && h.quality === 'observed' && h.daysEvidence
    && h.daysEvidence.table === snapshot.sources.financial.table && h.daysEvidence.version === expectedVersion
    && Number.isSafeInteger(h.daysEvidence.records) && h.daysEvidence.records > 0 && h.daysEvidence.records === h.collections
    && h.daysEvidence.collectionsUnique && h.daysEvidence.segmentsComplete);
  const receiptEvidence = (h: InventoryMonth | undefined) => Boolean(evidence(h) && finite(h!.receipts)
    && h!.receiptZeroEvidence?.table === snapshot.sources.financial.table
    && h!.receiptZeroEvidence?.version === expectedVersion && h!.receiptZeroEvidence?.year === h!.year
    && h!.receiptZeroEvidence?.month === h!.month && h!.receiptZeroEvidence?.records === h!.collections
    && h!.receiptZeroEvidence?.collectionsUnique && h!.receiptZeroEvidence?.nullRows === 0
    && Number.isSafeInteger(h!.receiptZeroEvidence?.zeroRows) && Number(h!.receiptZeroEvidence?.zeroRows) >= 0
    && Number.isSafeInteger(h!.receiptZeroEvidence?.nonzeroRows) && Number(h!.receiptZeroEvidence?.nonzeroRows) >= 0
    && h!.receiptZeroEvidence?.nonzeroRows === h!.receiptsEvidence
    && h!.receiptZeroEvidence!.zeroRows! + h!.receiptZeroEvidence!.nonzeroRows! === h!.collections
    && ((h!.receiptsEvidence ?? 0) > 0 || hasPublishedReceiptZero(h!)));
  const stockEvidence = (h: InventoryMonth | undefined) => {
    if (!evidence(h) || !finite(h!.closing) || h!.closing < 0 || h!.daysEvidence!.closingNullRows !== 0
      || h!.financialDays?.scopes.length !== 1 || h!.financialDays?.scopes[0] !== context.brand + '/' + context.className) return false;
    const previousIndex = h!.year * 12 + h!.month - 1;
    const previous = source.history.filter(p => p.source === 'bigquery' && p.quality === 'observed'
      && p.year * 12 + p.month === previousIndex);
    return previous.length === 1 && evidence(previous[0]) && previous[0].daysEvidence!.closingNullRows === 0
      && previous[0].financialDays?.scopes.length === 1 && previous[0].financialDays.scopes[0] === context.brand + '/' + context.className
      && finite(previous[0].closing) && finite(h!.opening)
      && ledger(previous[0].closing) === ledger(h!.opening);
  };
  const published = monthRange.filter(month => stockEvidence(row(month))).map(month => row(month)!);
  const latest = [...published].sort((a, b) => b.month - a.month)[0];
  const proposedGeneralAnchor: HybridPublishedStockAnchor | null = latest ? {
    year: latest.year, month: latest.month, closing: latest.closing,
    nextOpening: { year: latest.month === monthRange.length ? latest.year + 1 : latest.year,
      month: latest.month % monthRange.length + 1, value: latest.closing },
    table: snapshot.sources.financial.table, revision: sourceModifiedAt!, records: latest.daysEvidence!.records,
    condition: 'published-compatible-candidate', financialCertification: 'pending',
    provenance: 'Cierre publicado del mismo contexto y revisión, con Colecciones únicas, completas y sin saldos nulos. '
      + 'La continuidad de apertura se evalúa independientemente del saldo de cierre. Condicionado a cierre mensual, valorización y universo financiero; no certifica movimientos.',
  } : null;
  const effectiveGeneralAnchorMonth = last(general.filter(p => p.readOnly && row(p.month)
    && stockEvidence(row(p.month)) && finite(p.closing) && ledger(p.closing) === ledger(row(p.month)!.closing)).map(p => p.month));
  const historicalMonths = new Set(snapshot.study.input.months.map(p => p.month));
  const sourceStock = hybridInventoryStockCalendar(snapshot)??new Map(stocks.decisions.map(p => [JSON.stringify([p.year, p.month, p.groupId]), p]));
  const sourceReceipts = new Map(receipts.decisions.map(p => [p.month, p]));
  const availableScopes = scopes.map((scope): HybridFinancialScopeAvailability => {
    const generalScope = scope.scope.kind === 'general';
    const gender = scope.scope.kind === 'general' ? null : scope.scope.gender, type = scope.scope.kind === 'type' ? scope.scope.type : null;
    const members = snapshot.study.input.composition.groups.filter(g => generalScope || g.gender === gender && (type === null || g.type === type));
    const months = monthRange.map(month => {
      const actual = row(month), effective = scope.months.find(p => p.month === month), decision = decisions.find(p => p.month === month)!;
      const frame = original.commerce!.months.find(p => p.month === month)!;
      const own = generalScope ? frame.general : scope.scope.kind === 'gender'
        ? frame.genders.find(p => p.gender === gender) : frame.groups.find(p => p.id === scope.id);
      const commercialMode = original.originals.commercial!.months.find(p => p.month === month)?.mode;
      const direct = members.map(g => sourceStock.get(JSON.stringify([context.year, month, g.id])));
      const completeStock = members.length > 0 && direct.every(p => p?.direct !== null && p?.direct !== undefined);
      const priorYear = month === 1 ? context.year - 1 : context.year, priorMonth = month === 1 ? monthRange.length : month - 1;
      const directOpening = members.length > 0 && members.every(g => sourceStock.get(JSON.stringify([priorYear, priorMonth, g.id]))?.direct != null);
      const receipt = sourceReceipts.get(month),frameReceipts=distribution?.months.find(p=>p.month===month)?.rows;
      const completeReceipts = members.length>0&&(receipt?.accepted&&members.every(g=>Object.hasOwn(receipt.direct,g.id))
        ||distribution?.independentInventory&&members.every(g=>frameReceipts?.some(r=>r.id===g.id&&r.receiptOrigin==='direct-conditioned')));
      const sum = (values: string[]) => Number(inventoryMoney(values.reduce((n, v) => n + inventoryUnits(v, 9), 0n), 9));
      const historicalReceipts = generalScope ? metric(receiptEvidence(actual) ? actual!.receipts : null, 'observed',
        'CTO_ACUM_INGRESO original; evidencia independiente de stock y del horizonte futuro.')
        : metric(historicalMonths.has(month)||completeReceipts ? effective?.receipts : null, completeReceipts ? 'direct-conditioned' : 'reconstructed',
          effective?.provenance ?? 'Sin respaldo histórico compatible.', effective?.originalCells?.receipts?.availability === 'partial');
      const directStock = generalScope ? metric(stockEvidence(actual) ? actual!.closing : null, 'observed', proposedGeneralAnchor?.provenance ?? 'Saldo publicado no verificable.')
        : metric(completeStock ? sum(direct.map(p => p!.direct!)) : null, 'direct-conditioned',
          'TOTAL_STOCK_TBX; cierre, aditividad y CLP condicionados; no se completan grupos ausentes con cero.');
      if(generalScope && historicalReceipts.value === null && records(month).length) {
        historicalReceipts.state = actual?.receiptZeroEvidence?.nullRows ? 'null' : 'incompatible';
        historicalReceipts.provenance += ' Registros presentes sin evidencia financiera suficiente; no se interpretan como cero.';
      }
      if(generalScope && directStock.value === null && records(month).length) directStock.state = actual?.daysEvidence?.closingNullRows ? 'null' : 'incompatible';
      if(generalScope && actual && finite(actual.opening)) {
        const previousIndex=context.year*12+month-1;
        const previous=source.history.filter(h=>h.year*12+h.month===previousIndex && h.source==='bigquery' && h.quality==='observed');
        if(previous.length===1 && finite(previous[0].closing) && ledger(actual.opening)!==ledger(previous[0].closing)) {
          const difference=ledger(actual.opening)-ledger(previous[0].closing);
          directStock.provenance+=' Continuidad de apertura no conciliada: diferencia '+inventoryMoney(difference,9)
            +' MM CLP ('+inventoryMoney(difference,3)+' CLP) frente al cierre anterior. Los saldos originales se conservan; no se ajusta ni se distribuye esta diferencia.';
        }
      }
      if(!generalScope && !completeStock) {
        directStock.state = direct.some(p => p?.availability === 'possible-scale') ? 'possible-scale'
          : direct.some(p => p?.availability === 'incompatible') ? 'incompatible'
          : direct.some(p => p?.availability === 'null') ? 'null'
          : direct.some(p => p?.direct !== null && p?.direct !== undefined) ? 'partial' : 'absent';
      }
      return { month,
        commercial: { sales: own?.sales ?? null, cost: own?.cost ?? null, margin: own?.marginPercent ?? null,
          origin: generalScope ? decision.origin : commercialMode === 'observed' ? 'REAL' as const : 'ESTIMATED' as const,
          state: !finite(own?.sales) || !finite(own?.cost) ? 'absent' as const : own?.partial ? 'partial' as const : 'available' as const,
          provenance: generalScope ? decision.provenance : own?.provenance ?? 'Sin pareja comercial compatible.' },
        historicalReceipts, directStock,
        effectiveOpening: metric(effective?.opening, historicalMonths.has(month)||!generalScope&&hybridInventoryCalendarActive(snapshot)&&directOpening ? generalScope ? 'observed' : directOpening ? 'direct-conditioned' : 'reconstructed' : 'projected', effective?.provenance ?? 'Sin apertura compatible.', Boolean(effective?.partial)),
        effectiveReceipts: metric(effective?.receipts, historicalMonths.has(month)||completeReceipts ? historicalReceipts.origin : 'estimated', effective?.provenance ?? 'Sin ingreso compatible.', Boolean(effective?.partial)),
        effectiveClosing: metric(effective?.closing, historicalMonths.has(month)||!generalScope&&hybridInventoryCalendarActive(snapshot)&&completeStock ? generalScope ? 'observed' : completeStock ? 'direct-conditioned' : 'reconstructed' : 'projected', effective?.provenance ?? 'Sin cierre compatible.', Boolean(effective?.partial)),
      };
    });
    return { id: scope.id, scope: structuredClone(scope.scope), months,
      lastCommercialRealMonth: last(months.filter(p => p.commercial.origin === 'REAL' && p.commercial.state === 'available').map(p => p.month)),
      lastHistoricalReceiptMonth: last(months.filter(p => p.historicalReceipts.state === 'available').map(p => p.month)),
      lastDirectStockMonth: last(months.filter(p => p.directStock.state === 'available').map(p => p.month)) };
  });
  const advances = proposedGeneralAnchor && effectiveGeneralAnchorMonth !== null && proposedGeneralAnchor.month > effectiveGeneralAnchorMonth;
  return { method: 'hybrid-financial-availability-preparation-v1', context: { brand: context.brand, className: context.className, year: context.year },
    identity: { ...identity }, revisions: { history: historyVersion!, financial: sourceModifiedAt!,
      commercial: commercial!.cacheVersion!, receipts: receipts.source.table.revision, stock: stocks.source.table.revision },
    scopes: availableScopes, effectiveGeneralAnchorMonth, proposedGeneralAnchor,
    publication: { state: 'original-retained', candidateApplied: false, blockers: advances ? [
      { code: 'inventory-cut-contract', reason: 'El contrato vigente conserva el ancla y la propagación originales. Las etapas 1–2 no activan otro corte ni modifican editor o distribuidor.' },
      { code: 'indicator-cut-contract', reason: 'Cobertura y GMROI exigen todavía continuidad M2 desde el corte original. Debe adaptarse ese contrato antes de publicar el nuevo escenario.' },
    ] : [] } };
}
