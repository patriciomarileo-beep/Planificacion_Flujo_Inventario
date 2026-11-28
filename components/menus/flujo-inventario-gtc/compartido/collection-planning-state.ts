import { collectionCommercialMode } from './commercial-distribution';
import type { CommercialDistributionMode } from './commercial-distribution';
import { businessPlanTotals, editBusinessDetail, editBusinessTotal } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { acceptedOpeningCurrent, STOCK_TOLERANCE } from './stock-opening-distribution';
import type { AcceptedStockOpening, AggregateStockSource, StockDistribution } from './stock-opening-distribution';
import type { BusinessField, BusinessMonthPlans, BusinessPlanEntry } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import { commercialSeasonMonths } from './historical-planning-base';
import { allocationWarnings } from './gtc-allocation-model';
import { gtcHistoryKey } from './gtc-history-model';
import { prepareCollectionPlanningSource } from './planning-source-adapter';
import type { CollectionSourceInput, CommercialPhase, CollectionPlanningScope, AdoptedCollectionAssumptions, ExplicitPlanningAmount, PreparedCollectionSource } from './planning-source-adapter';
import { simulateInventory } from './projection-model';
import type { ProjectionContext, SimulationInputs } from './projection-model';

type Origin = Omit<ExplicitPlanningAmount, 'value'>;
interface BusinessState { entries: BusinessPlanEntry[]; origins: Record<string, Partial<Record<BusinessField, Origin>>> }
interface CollectionMonthDraft {
  base?: BusinessState;
  edited?: BusinessState;
  receipt?: string;
  adjustment?: string;
  simulationBase?: {
    receipts?: ExplicitPlanningAmount;
    adjustments?: ExplicitPlanningAmount;
    businesses?: Array<{ name: string | null; sales?: ExplicitPlanningAmount; cost?: ExplicitPlanningAmount }>;
  };
  receiptOrigin?: string;
  receiptBase?: ExplicitPlanningAmount;
  totals?: Partial<Record<BusinessField, string>>;
}
export interface CollectionPlanningDraft {
  opening: string;
  openingManual?: boolean;
  openingBase?: AcceptedStockOpening;
  openingPrevious?: { raw: string; manual?: boolean; base?: AcceptedStockOpening };
  commercialPhaseShares?: Partial<Record<CommercialPhase, string>>;
  receiptReferenceCollection?: string;
  receiptMethod?: 'v1' | 'comparable';
  commercialDistributionMode?: CommercialDistributionMode;
  commercialModeEdits?: Partial<Record<CommercialDistributionMode, Record<string, Pick<CollectionMonthDraft,'base'|'edited'|'totals'>>>>;
  commercialMethod?: 'v1' | 'collection-life-v1';
  commercialReference?: { collection: string; year: number };
  lastCompletion?: { sales: number; receipts: number; costs: number };
  annualPreparation?: {
    adoptedOpening?: AcceptedStockOpening;
    before: Record<string, CollectionMonthDraft['simulationBase']>;
    after: Record<string, CollectionMonthDraft['simulationBase']>;
    previousGenerated?: CollectionPlanningDraft['generated'];
    generated?: CollectionPlanningDraft['generated'];
  };
  generated?: { policy: 'annual-base-v1'; sales: number; receipts: number; adjustments: number };
  lastBaseApplication?: { sales: number; margins: number; receipts: number };
  zeroAdjustments: boolean;
  referenceApproval: string | null;
  verifiedBusinesses: Record<string, boolean>;
  months: Record<string, CollectionMonthDraft>;
}
export type CollectionPlanningDrafts = Record<string, CollectionPlanningDraft>;
export const EMPTY_COLLECTION_DRAFT: CollectionPlanningDraft = {
  opening: '', zeroAdjustments: false, referenceApproval: null, verifiedBusinesses: {}, months: {},
};
export interface AnnualPlanStock {
  source: AggregateStockSource | null;
  activeDistribution?: StockDistribution;
  proposal?: StockDistribution | null;
}
export type CollectionPlanningAction = { scope: CollectionPlanningScope } & (
  { type: 'generate-plan'; input: CollectionSourceInput; stock: AnnualPlanStock; reviewedToken: string }
  | { type: 'undo-plan' }
  | { type: 'generate-annual'; prepared: PreparedCollectionSource; reviewedToken: string }
  | { type: 'undo-generation' }
  | { type: 'adjustment'; period: string; raw: string }
  | { type: 'distribution-opening'; distribution: StockDistribution; source: AggregateStockSource; replaceConfirmed: boolean }
  | { type: 'restore-distribution-opening' }
  | { type: 'commercial-phase-share'; phase: CommercialPhase; raw: string }
  | { type: 'complete-pending'; prepared: PreparedCollectionSource; selection: CollectionCompletionSelection; reviewedToken: string }
  | { type: 'commercial-reference'; collection: string; year: number }
  | { type: 'adopt-base'; prepared: PreparedCollectionSource; part: CollectionBasePart;
      reviewedToken: string; currentToken: string; ready: boolean }
  | { type: 'commercial-distribution-mode'; mode: CommercialDistributionMode }
  | { type: 'commercial-method'; method: 'v1' | 'collection-life-v1' }
  | { type: 'receipt-method'; method: 'v1' | 'comparable' }
  | { type: 'receipt-reference'; collection: string } | { type: 'adopt-receipts'; prepared: PreparedCollectionSource }
  | { type: 'opening'; raw: string } | { type: 'receipt'; period: string; raw: string; origin?: string }
  | { type: 'zero-adjustments'; enabled: boolean } | { type: 'approve-reference'; reference: string | null }
  | { type: 'verify-business'; verification: string; enabled: boolean }
  | { type: 'adopt'; prepared: PreparedCollectionSource; months?: readonly number[]; eligibleSalesOnly?: boolean }
  | { type: 'business'; period: string; name: string | null; field: BusinessField; raw: string; names: Array<string | null>; origin?: string; baseline?: BusinessPlanEntry[] }
  | { type: 'total'; period: string; field: BusinessField; raw: string; names: Array<string | null>; baseline?: BusinessPlanEntry[] }
  | { type: 'reset-month'; period: string }
);
const ownName = (name: string | null) => JSON.stringify(name);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const amount = (raw: string): number | null => raw.trim() === '' || !finite(Number(raw)) ? null : Number(raw);
const pendingEntries = (names: Array<string | null>): BusinessPlanEntry[] => names.map(name => ({ name, sales: null, margin: null, cost: null }));
const manual: Origin = { status: 'manual', origin: 'Supuesto manual de la Colección seleccionada; no es presupuesto aprobado.' };
function businessState(draft: CollectionPlanningDraft, period: string, names: Array<string | null>, baseline?: BusinessPlanEntry[]): BusinessState {
  const state = draft.months[period]?.edited ?? draft.months[period]?.base;
  return { entries: names.map(name => {
    const stored = state?.entries.find(entry => entry.name === name), automatic = baseline?.find(entry => entry.name === name);
    if (!automatic) return stored ?? pendingEntries([name])[0];
    const origins = state?.origins[ownName(name)] ?? {};
    return { name, sales: origins.sales ? stored?.sales ?? null : automatic.sales,
      margin: origins.margin ? stored?.margin ?? null : automatic.margin,
      cost: origins.cost ? stored?.cost ?? null : automatic.cost,
      ...(stored?.drafts ? { drafts: { ...stored.drafts } } : {}) };
  }), origins: state?.origins ?? {} };
}
export function canEditCollectionTotal(entries: readonly BusinessPlanEntry[], field: BusinessField): boolean {
  const totals = businessPlanTotals(entries), basis = field === 'cost' ? totals.cost : totals.sales;
  return finite(basis) && basis > 0 && entries.every(entry => ![entry.sales,entry.cost].some(value=>finite(value)&&value<0));
}
export type CollectionBasePart = 'all' | 'commercial' | 'receipts';
function adoptedCounts(draft: CollectionPlanningDraft) {
  const origins = Object.values(draft.months).flatMap(month => Object.values((month.edited ?? month.base)?.origins ?? {}));
  return { sales: origins.filter(row => row.sales?.status === 'adoptado').length,
    margins: origins.filter(row => row.margin?.status === 'adoptado').length,
    receipts: Object.values(draft.months).filter(row => row.receiptBase?.status === 'adoptado').length };
}
export interface CollectionCompletionSelection {
  months: readonly number[];
  variable: 'sales' | 'receipts';
  businesses: readonly (string | null)[];
  decision: 'zero' | 'amount' | 'activity';
  raw?: string;
}
interface CompletionCell {
  year: number; month: number; period: string; name: string | null;
  variable: 'sales' | 'receipts'; explicitCost: boolean; warnings: string[]; proposalRevision: string;
}
/** Selection/preview only. No financial formula or automatic inference from missing historical records. */
export function collectionCompletionPreview(prepared: PreparedCollectionSource, draft: CollectionPlanningDraft,
  selection: CollectionCompletionSelection) {
  const cells: CompletionCell[] = [], protectedCells: Array<{ month: number; name: string | null; reason: string; value?: number | null }> = [];
  const valid = prepared.key === gtcHistoryKey(prepared.scope) && prepared.months.length === 12
    && new Set(prepared.months.map(row => row.month)).size === 12
    && prepared.months.every(row => row.year === prepared.scope.year && Number.isInteger(row.month) && row.month >= 1 && row.month <= 12)
    && selection.months.length > 0 && new Set(selection.months).size === selection.months.length
    && selection.months.every(month => Number.isInteger(month) && month >= 1 && month <= 12)
    && (selection.variable === 'sales' || selection.variable === 'receipts')
    && (selection.decision === 'zero' || selection.decision === 'activity'
      || selection.decision === 'amount' && typeof selection.raw === 'string' && selection.raw.trim() !== ''
        && finite(Number(selection.raw)) && Number(selection.raw) >= 0);
  const isZero = selection.decision === 'zero' || selection.decision === 'amount' && Number(selection.raw) === 0;
  if (valid) for (const month of prepared.months.filter(row => selection.months.includes(row.month))) {
    const period = month.year + '-' + month.month, stored = draft.months[period];
    if (selection.variable === 'receipts') {
      if (month.receipts.value !== null || month.receipts.status !== 'pendiente' || stored?.receipt !== undefined || stored?.receiptBase) {
        protectedCells.push({ month: month.month, name: null, value: month.receipts.value, reason: 'Ingreso automático, adoptado o manual existente; también se conserva el vacío explícito.' }); continue;
      }
      cells.push({ year: month.year, month: month.month, period, name: null, variable: 'receipts', explicitCost: false,
        proposalRevision: JSON.stringify([month.receiptProposal.reference, month.receiptProposal.value, month.receiptProposal.status]),
        warnings: [...month.receiptProposal.warnings, ...(month.receiptProposal.status === 'propuesto'
          ? ['Existe una propuesta de ingreso: definir otro importe será un supuesto futuro distinto, no un histórico observado.'] : [])] });
    } else {
      for (const name of new Set(selection.businesses)) {
        const row = month.businesses.find(item => item.name === name);
        if (!row) { protectedCells.push({ month: month.month, name, reason: 'Negocio ajeno al catálogo financiero del período.' }); continue; }
        const state = businessState(draft, period, month.businesses.map(item => item.name));
        const previous = state.entries.find(item => item.name === name), origin = state.origins[ownName(name)];
        if (row.sales.value !== null || !['pendiente', 'estimado'].includes(row.sales.status) || previous?.sales !== null
          || origin?.sales || previous?.drafts?.sales !== undefined) {
          protectedCells.push({ month: month.month, name, value: previous?.sales ?? row.sales.value, reason: 'Venta automática, adoptada o manual existente; también se conserva el vacío explícito.' }); continue;
        }
        if (row.cost.status !== 'pendiente' || origin?.cost || previous?.drafts?.cost !== undefined
          || row.margin.value === null && (row.margin.status !== 'pendiente' || origin?.margin || previous?.drafts?.margin !== undefined)) {
          protectedCells.push({ month: month.month, name, reason: 'Costo o margen pendiente por una edición previa; conserva esa decisión y completa en la hoja.' }); continue;
        }
        cells.push({ year: month.year, month: month.month, period, name, variable: 'sales',
          explicitCost: isZero && row.margin.value === null,
          proposalRevision: JSON.stringify([row.proposal.sales.reference, row.proposal.sales.value, row.proposal.sales.status]),
          warnings: [...row.proposal.sales.warnings, ...(['propuesto', 'estimado'].includes(row.proposal.sales.status)
            ? ['Existe una venta propuesta sin adoptar: definir otro importe sustituye esa posibilidad por un supuesto manual.'] : [])] });
      }
    }
  }
  const token = JSON.stringify([prepared.key, selection, valid, cells, protectedCells]);
  return { valid, cells, protectedCells, token };
}
/** Coordinates existing eligibility checks; no commercial, cost or stock calculation is duplicated. */
export function collectionGenerationPreview(prepared:PreparedCollectionSource,draft:CollectionPlanningDraft) {
  const months=Array.from({length:12},(_,i)=>i+1),businesses=[...new Set(prepared.months.flatMap(r=>r.businesses.map(b=>b.name)))];
  const sales=collectionCompletionPreview(prepared,draft,{months,businesses,variable:'sales',decision:'zero'});
  const receipts=collectionCompletionPreview(prepared,draft,{months,businesses:[],variable:'receipts',decision:'zero'});
  const adjustments=prepared.months.filter(row=>row.adjustments.value===null&&row.adjustments.status==='pendiente'
    &&draft.months[row.year+'-'+row.month]?.adjustment===undefined);
  const valid=sales.valid&&receipts.valid&&prepared.scope.gender===GTC_ALL&&prepared.scope.type===GTC_ALL
    &&prepared.scope.collection!==GTC_ALL&&prepared.opening.value!==null&&finite(prepared.opening.value)&&prepared.opening.value>=0
    &&prepared.months.every(r=>r.businesses.length>0);
  return {valid,sales,receipts,adjustments,
    token:JSON.stringify([prepared.key,prepared.opening,draft.opening,draft.openingBase,draft.openingManual,draft.months,draft.zeroAdjustments,sales.token,receipts.token,adjustments])};
}
/** Preview the existing two transitions without committing either one. */
export function collectionAnnualPlanPreview(input: CollectionSourceInput, draft: CollectionPlanningDraft, stock: AnnualPlanStock) {
  const prepared = prepareCollectionPlanningSource({ ...input,
    adopted: collectionAssumptions(input.scope, draft, stock.source, stock.activeDistribution) });
  const key = gtcHistoryKey(prepared.scope);
  let reason = stock.source && (stock.source.brand !== input.scope.brand || stock.source.className !== input.scope.className
    || stock.source.year !== input.scope.year) ? 'El agregado pertenece a otro contexto.' : '', plans: CollectionPlanningDrafts = { [key]: draft }, adoptsOpening = false;
  const hasManual = Boolean(draft.openingManual || !draft.openingBase && draft.opening !== '');
  const stale = Boolean(draft.openingBase && !draft.openingManual
    && !acceptedOpeningCurrent(draft.openingBase, stock.source, stock.activeDistribution, prepared.scope.collection));
  if (stale && !stock.proposal) reason = 'La apertura estimada quedó invalidada. Revisa la distribución actual o define una apertura manual.';
  else if (stale || prepared.opening.value === null) {
    if (hasManual) reason = 'La apertura manual está vacía o no es válida; complétala antes de generar.';
    else if (stock.source && stock.proposal) {
      const accepted = collectionPlanningReducer(plans, { type: 'distribution-opening', scope: prepared.scope,
        source: stock.source, distribution: stock.proposal, replaceConfirmed: false });
      if (accepted === plans) reason = 'No hay una propuesta de apertura válida para este contexto.';
      else { plans = accepted; adoptsOpening = true; }
    } else reason = 'No es posible generar la planificación porque falta el stock inicial.';
  }
  const nextDraft = plans[key];
  const nextPrepared = adoptsOpening ? prepareCollectionPlanningSource({ ...input,
    adopted: collectionAssumptions(input.scope, nextDraft, stock.source, stock.proposal ?? undefined) }) : prepared;
  const generation = collectionGenerationPreview(nextPrepared, nextDraft);
  if (input.commercialDistribution?.mode==='signed' && input.commercialDistribution.points.some(point=>point.status==='discrepant'))
    reason = 'La distribución comercial experimental no concilia con V1; revisa las diferencias antes de generar.';
  if (!reason && !generation.valid) reason = 'Revisa la apertura y la cobertura de negocios financieros del escenario.';
  const generatedPlans = !reason && generation.valid ? collectionPlanningReducer(plans, {
    type: 'generate-annual', scope: prepared.scope, prepared: nextPrepared, reviewedToken: generation.token,
  }) : plans;
  const generatedDraft = generatedPlans[key];
  if (!reason) {
    const updated = prepareCollectionPlanningSource({ ...input, adopted:
      collectionAssumptions(input.scope, generatedDraft, stock.source, adoptsOpening ? stock.proposal ?? undefined : stock.activeDistribution) });
    const bridge = collectionEngineInputs(updated, generatedDraft);
    const months = simulateInventory(bridge.context, bridge.inputs).months.filter(row => row.year === prepared.scope.year);
    const blocked = months.filter(row => row.opening === null || row.closing === null);
    if (months.length !== 12 || blocked.length) reason = blocked.length
      ? blocked[0].month + '/' + blocked[0].year + ': ' + blocked[0].missing.join(', ')
        + (blocked.length > 1 ? '. Hay ' + blocked.length + ' meses bloqueados por estas entradas y su continuidad.' : '')
      : 'Faltan meses del escenario.';
  }
  const token = JSON.stringify([input, draft, stock.source?.token, stock.activeDistribution, stock.proposal]);
  return { valid: !reason && generation.valid, reason, token, adoptsOpening, opening: nextPrepared.opening,
    draft: nextDraft, generatedDraft, prepared: nextPrepared, generation };
}
function restoreGeneratedBase(current: CollectionMonthDraft['simulationBase'], before: CollectionMonthDraft['simulationBase'],
  after: CollectionMonthDraft['simulationBase']): CollectionMonthDraft['simulationBase'] {
  if (!current || !after) return current;
  const restored = structuredClone(current);
  for (const field of ['receipts', 'adjustments'] as const) {
    if (after[field] && JSON.stringify(current[field]) === JSON.stringify(after[field])) {
      if (before?.[field]) restored[field] = before[field];
      else delete restored[field];
    }
  }
  restored.businesses = (current.businesses ?? []).flatMap(entry => {
    const generated = after.businesses?.find(row => row.name === entry.name);
    const prior = before?.businesses?.find(row => row.name === entry.name);
    const next = { ...entry };
    for (const field of ['sales', 'cost'] as const) if (generated?.[field]
      && JSON.stringify(entry[field]) === JSON.stringify(generated[field])) {
      if (prior?.[field]) next[field] = prior[field]; else delete next[field];
    }
    return next.sales || next.cost ? [next] : [];
  });
  if (!restored.businesses.length) delete restored.businesses;
  return restored.receipts || restored.adjustments || restored.businesses?.length ? restored : undefined;
}
export function collectionPlanningReducer(plans: CollectionPlanningDrafts, action: CollectionPlanningAction): CollectionPlanningDrafts {
  const key = gtcHistoryKey(action.scope), draft = plans[key] ?? EMPTY_COLLECTION_DRAFT;
  let next: CollectionPlanningDraft;
  if (action.type === 'commercial-distribution-mode') {
    if (![ 'conservative','signed' ].includes(action.mode) || action.scope.collection === GTC_ALL
      || action.scope.gender !== GTC_ALL || action.scope.type !== GTC_ALL) return plans;
    const previousMode = collectionCommercialMode(plans,action.scope);
    if (previousMode === action.mode) return plans;
    const result = {...plans};
    for (const [id,own] of Object.entries(plans)) {
      let scope: unknown; try { scope=JSON.parse(id); } catch { continue; }
      if (!Array.isArray(scope) || scope.length!==6 || scope[0]!==action.scope.brand || scope[1]!==action.scope.className
        || scope[5]!==action.scope.year || scope[2]===GTC_ALL || scope[3]!==GTC_ALL || scope[4]!==GTC_ALL) continue;
      const saved = Object.fromEntries(Object.entries(own.months).map(([period,month])=>[period,Object.fromEntries(Object.entries({base:month.base,edited:month.edited,totals:month.totals}).filter(([,value])=>value!==undefined))]));
      const restore = own.commercialModeEdits?.[action.mode] ?? {};
      const months = Object.fromEntries([...new Set([...Object.keys(own.months),...Object.keys(restore)])].map(period=>{
        const {base:_base,edited:_edited,totals:_totals,...financial}=own.months[period]??{};
        return [period,{...financial,...restore[period]}];
      }));
      result[id]={...own,months,commercialModeEdits:{...own.commercialModeEdits,[previousMode]:saved}};
    }
    const settingKey=gtcHistoryKey({...action.scope,collection:GTC_ALL});
    result[settingKey]={...(plans[settingKey]??EMPTY_COLLECTION_DRAFT),commercialDistributionMode:action.mode};
    return result;
  }
  if (action.type === 'generate-plan') {
    if (action.input.commercialDistribution && action.input.commercialDistribution.mode !== collectionCommercialMode(plans,action.scope)) return plans;
    if (gtcHistoryKey(action.input.scope) !== key) return plans;
    const review = collectionAnnualPlanPreview(action.input, draft, action.stock);
    if (!review.valid || review.token !== action.reviewedToken) return plans;
    const result = review.generatedDraft;
    if (draft.annualPreparation && JSON.stringify(result) === JSON.stringify(draft)) return plans;
    // Retain the first operation's undo boundary when generating again after later edits.
    const operation = draft.annualPreparation;
    const periods = [...new Set([...Object.keys(draft.months), ...Object.keys(result.months)])];
    next = { ...result, annualPreparation: {
      adoptedOpening: operation?.adoptedOpening ?? (review.adoptsOpening ? result.openingBase : undefined),
      before: operation?.before ?? Object.fromEntries(periods.map(period => [period, draft.months[period]?.simulationBase])),
      after: Object.fromEntries(periods.map(period => [period, result.months[period]?.simulationBase])),
      previousGenerated: operation ? operation.previousGenerated : draft.generated, generated: result.generated,
    } };
  } else if (action.type === 'undo-plan') {
    const operation = draft.annualPreparation;
    if (!operation) return plans;
    const months = Object.fromEntries(Object.entries(draft.months).map(([period, month]) => [period, {
      ...month, simulationBase: restoreGeneratedBase(month.simulationBase, operation.before[period], operation.after[period]),
    }]));
    next = { ...draft, months, annualPreparation: undefined,
      generated: JSON.stringify(draft.generated) === JSON.stringify(operation.generated) ? operation.previousGenerated : draft.generated };
    if (operation.adoptedOpening && !draft.openingManual
      && JSON.stringify(draft.openingBase) === JSON.stringify(operation.adoptedOpening)) {
      next = collectionPlanningReducer({ [key]: next }, { type: 'restore-distribution-opening', scope: action.scope })[key];
    }
  } else if (action.type === 'generate-annual') {
    const review = collectionGenerationPreview(action.prepared, draft);
    if (action.prepared.key !== key || !review.valid || review.token !== action.reviewedToken) return plans;
    if (draft.generated && review.sales.cells.length + review.receipts.cells.length + review.adjustments.length === 0) return plans;
    const months = structuredClone(draft.months);
    const hypothesis = (origin: string): ExplicitPlanningAmount => ({value:0,status:'supuesto',origin});
    for (const cell of review.sales.cells) {
      const month = months[cell.period] ?? {}, simulationBase = month.simulationBase ?? {};
      const businesses = [...(simulationBase.businesses ?? [])];
      businesses.push({name:cell.name,
        sales:hypothesis('Supuesto de simulación: sin actividad modelada en este negocio y mes; no es venta histórica cero. Referencias insuficientes después del modelo comercial existente.'),
        ...(cell.explicitCost ? {cost:hypothesis('Regla original de costo cero para venta cero sin margen calculable; supuesto de simulación, no costo histórico.')} : {})});
      months[cell.period] = {...month,simulationBase:{...simulationBase,businesses}};
    }
    for (const cell of review.receipts.cells) {
      const month = months[cell.period] ?? {};
      months[cell.period] = {...month,simulationBase:{...month.simulationBase,
        receipts:hypothesis('Supuesto de simulación: sin recepción adicional prevista en este mes hasta editarlo; no confirma ausencia de compras ni un cero histórico.')}};
    }
    for (const row of review.adjustments) {
      const period = row.year+'-'+row.month, month = months[period] ?? {};
      months[period] = {...month,simulationBase:{...month.simulationBase,
        adjustments:hypothesis('Supuesto de simulación: sin ajustes extraordinarios futuros modelados; no es un ajuste histórico ni una confirmación oficial.')}};
    }
    next = {...draft,months,generated:{policy:'annual-base-v1',sales:review.sales.cells.length,
      receipts:review.receipts.cells.length,adjustments:review.adjustments.length}};
  } else if (action.type === 'undo-generation') {
    if (!draft.generated) return plans;
    const months = Object.fromEntries(Object.entries(draft.months).map(([period,row])=>{
      const {simulationBase:_simulationBase,...remaining}=row;return [period,remaining];
    }));
    next={...draft,months,generated:undefined};
  } else if (action.type === 'distribution-opening') {
    const d = action.distribution, row = d.allocations.find(r => r.collection === action.scope.collection);
    const sum = d.allocations.reduce((total, r) => total + r.amount, 0);
    if (action.scope.gender !== GTC_ALL || action.scope.type !== GTC_ALL) return plans;
    if (!row || !d.valid || d.source.token !== action.source.token || d.source.brand !== action.scope.brand
      || d.source.className !== action.scope.className || d.source.year !== action.scope.year
      || !finite(row.amount) || row.amount < 0 || d.residual < -STOCK_TOLERANCE
      || Math.abs(sum + d.residual - d.source.value) > STOCK_TOLERANCE
      || draft.opening !== '' && (draft.openingManual || !draft.openingBase) && !action.replaceConfirmed) return plans;
    if (!draft.openingManual && draft.openingBase?.distributionId === d.id
      && draft.openingBase.sourceToken === d.source.token && draft.openingBase.value === row.amount) return plans;
    next = { ...draft, opening: String(row.amount), openingManual: false,
      openingPrevious: { raw: draft.opening, manual: draft.openingManual, base: draft.openingBase },
      openingBase: { value: row.amount, distributionId: d.id, sourceToken: d.source.token, revision: d.revision,
        referenceYear: d.referenceYear, referenceVersion: d.referenceVersion,
        origin: 'Apertura estimada experimental aceptada: agregado × participación de consolidada histórica no validada. '
          + 'Fuente agregada: ' + d.source.origin + '; corte diciembre ' + d.referenceYear + '; versión ' + d.referenceVersion } };
  } else if (action.type === 'restore-distribution-opening') {
    if (!draft.openingPrevious) return plans;
    next = { ...draft, opening: draft.openingPrevious.raw, openingManual: draft.openingPrevious.manual,
      openingBase: draft.openingPrevious.base, openingPrevious: undefined };
  } else if (action.type === 'commercial-phase-share') next = { ...draft,
    commercialPhaseShares: { ...draft.commercialPhaseShares, [action.phase]: action.raw } };
  else if (action.type === 'complete-pending') {
    if (action.prepared.key !== key || gtcHistoryKey(action.prepared.scope) !== key || !['zero', 'amount'].includes(action.selection.decision)) return plans;
    const preview = collectionCompletionPreview(action.prepared, draft, action.selection);
    if (!preview.valid || !preview.cells.length || preview.token !== action.reviewedToken) return plans;
    let result = plans;
    const raw = action.selection.decision === 'zero' ? '0' : action.selection.raw!;
    const isZero = Number(raw) === 0;
    const automaticMonths = collectionEngineInputs(action.prepared, draft).businessMonths;
    let sales = 0, receipts = 0, costs = 0;
    for (const cell of preview.cells) {
      if (cell.variable === 'receipts') {
        result = collectionPlanningReducer(result, { type: 'receipt', scope: action.scope, period: cell.period,
          raw, origin: isZero
            ? 'Supuesto de escenario: sin ingresos adicionales. Supuesto manual: sin ingresos previstos; no es un cero histórico observado.'
            : 'Supuesto de escenario: ingreso manual previsto para este mes; no es una recepción confirmada ni un histórico observado.' });
        receipts++;
      } else {
        const names = action.prepared.months.find(row => row.month === cell.month)!.businesses.map(row => row.name);
        result = collectionPlanningReducer(result, { type: 'business', scope: action.scope, period: cell.period, name: cell.name,
          field: 'sales', raw, names, baseline: automaticMonths[cell.period], origin: (isZero
            ? 'Supuesto manual: sin ventas previstas. No altera las referencias históricas.'
            : 'Supuesto de escenario: venta manual prevista, no es histórico ni presupuesto aprobado.')
            + (cell.warnings.length ? ' Advertencias revisadas: ' + cell.warnings.join(' ') : '') });
        sales++;
        if (cell.explicitCost) {
          result = collectionPlanningReducer(result, { type: 'business', scope: action.scope, period: cell.period, name: cell.name,
            field: 'cost', raw: '0', names, origin: 'Supuesto manual: salidas a costo cero junto a la decisión sin ventas previstas, revisado en la preparación. Con venta cero el margen no es calculable.' });
          costs++;
        }
      }
    }
    return { ...result, [key]: { ...result[key], lastCompletion: { sales, receipts, costs } } };
  }
  else if (action.type === 'adopt-base') {
    if (!action.ready || !action.reviewedToken || action.reviewedToken !== action.currentToken || action.prepared.key !== key
      || gtcHistoryKey(action.prepared.scope) !== key || action.prepared.months.length !== 12
      || new Set(action.prepared.months.map(row => row.month)).size !== 12
      || action.prepared.months.some(row => row.year !== action.scope.year || !Number.isInteger(row.month) || row.month < 1 || row.month > 12)) return plans;
    const before = adoptedCounts(draft);
    let result = plans;
    if (action.part !== 'receipts') result = collectionPlanningReducer(result, {
      type: 'adopt', scope: action.scope, prepared: action.prepared, eligibleSalesOnly: true,
    });
    if (action.part !== 'commercial') result = collectionPlanningReducer(result, {
      type: 'adopt-receipts', scope: action.scope, prepared: action.prepared,
    });
    const updated = result[key] ?? draft, after = adoptedCounts(updated);
    if (after.sales === before.sales && after.margins === before.margins && after.receipts === before.receipts) return plans;
    return { ...result, [key]: { ...updated, lastBaseApplication: {
      sales: after.sales - before.sales, margins: after.margins - before.margins, receipts: after.receipts - before.receipts,
    } } };
  }
  else if (action.type === 'commercial-method') next = {...draft,commercialMethod:action.method};
  else if (action.type === 'commercial-reference') next = { ...draft, commercialReference: { collection: action.collection, year: action.year } };
  else if (action.type === 'receipt-reference') next = { ...draft, receiptReferenceCollection: action.collection };
  else if (action.type === 'adopt-receipts') {
    if (action.prepared.key !== key) return plans;
    const months = { ...draft.months };
    for (const row of action.prepared.months) {
      const proposal = row.receiptProposal, period = row.year + '-' + row.month;
      const previous = months[period] ?? {};
      if (row.year !== action.scope.year || previous.receipt !== undefined || previous.receiptBase
        || proposal?.status !== 'propuesto' || !finite(proposal.value) || proposal.value < 0
        || proposal.warnings.length || !proposal.reference) continue;
      months[period] = { ...previous, receiptBase: { value: proposal.value, status: 'adoptado',
        origin: proposal.origin, warnings: [...proposal.warnings], reference: { ...proposal.reference } } };
    }
    next = { ...draft, months };
  }
  else if (action.type === 'opening') next = { ...draft, opening: action.raw, openingManual: true };
  else if (action.type === 'receipt-method') next = { ...draft, receiptMethod: action.method };
  else if (action.type === 'zero-adjustments') next = { ...draft, zeroAdjustments: action.enabled };
  else if (action.type === 'approve-reference') next = { ...draft, referenceApproval: action.reference };
  else if (action.type === 'verify-business') next = { ...draft, verifiedBusinesses: { ...draft.verifiedBusinesses, [action.verification]: action.enabled } };
  else if (action.type === 'adopt') {
    if (action.prepared.key !== key) return plans;
    const months = { ...draft.months };
    const requested = action.months ?? commercialSeasonMonths(action.scope);
    for (const month of action.prepared.months) {
      if (!requested.includes(month.month) || month.businesses.some(row =>
        allocationWarnings(row.proposal.sales.reference?.year ?? 0, month.month).length > 0)) continue;
      const period = month.year + '-' + month.month, previous = months[period] ?? {};
      const names = month.businesses.map(entry => entry.name);
      const current = businessState(draft, period, names);
      let base: BusinessState = { entries: names.map(name => previous.base?.entries.find(entry => entry.name === name) ?? pendingEntries([name])[0]),
        origins: structuredClone(previous.base?.origins ?? {}) };
      let edited: BusinessState | undefined = previous.edited ? structuredClone(current) : undefined;
      let changed = false;
      for (const proposal of month.businesses) {
        if (action.eligibleSalesOnly && proposal.proposal.sales.status !== 'propuesto') continue;
        const token = ownName(proposal.name), existing = current.entries.find(entry => entry.name === proposal.name)!;
        for (const field of ['sales', 'margin'] as const) {
          const suggestion = proposal.proposal[field];
          if (suggestion.status !== 'propuesto' || !finite(suggestion.value) || suggestion.value < 0
            || current.origins[token]?.[field] || existing.drafts?.[field] !== undefined
            || field === 'margin' && existing.drafts?.cost !== undefined) continue;
          const origin: Origin = { status: 'adoptado', origin: suggestion.origin,
            warnings: [...suggestion.warnings], ...(suggestion.reference ? { reference: { ...suggestion.reference } } : {}) };
          base.entries = editBusinessDetail(base.entries, proposal.name, field, String(suggestion.value))
            .map(entry => entry.name === proposal.name ? { ...entry, drafts: undefined } : entry);
          base.origins[token] = { ...base.origins[token], [field]: origin };
          if (edited) {
            const manualCost = edited.entries.find(entry => entry.name === proposal.name)?.drafts?.cost;
            edited.entries = editBusinessDetail(edited.entries, proposal.name, field, String(suggestion.value));
            if (manualCost !== undefined) edited.entries = editBusinessDetail(edited.entries, proposal.name, 'cost', manualCost);
            edited.entries = edited.entries.map(entry => {
              if (entry.name !== proposal.name) return entry;
              const drafts = { ...entry.drafts }; delete drafts[field]; return { ...entry, drafts };
            });
            edited.origins[token] = { ...edited.origins[token], [field]: origin };
          }
          changed = true;
        }
      }
      if (changed) months[period] = { ...previous, base, ...(edited ? { edited } : {}) };
    }
    next = { ...draft, months };
  } else {
    if (!Array.from({ length: 12 }, (_, i) => action.scope.year + '-' + (i + 1)).includes(action.period)) return plans;
    const previous = draft.months[action.period] ?? {};
    let month: CollectionMonthDraft;
    if (action.type === 'receipt') month = { ...previous, receipt: action.raw, receiptOrigin: action.origin };
    else if (action.type === 'adjustment') month = {...previous,adjustment:action.raw};
    else if (action.type === 'reset-month') month = { base: previous.base, receiptBase: previous.receiptBase, simulationBase:previous.simulationBase };
    else {
      const state = businessState(draft, action.period, action.names, action.baseline);
      if (collectionCommercialMode(plans,action.scope)==='signed') {
        const affected = action.type==='business' ? state.entries.filter(entry=>entry.name===action.name) : state.entries;
        if (action.raw.trim()!=='' && Number(action.raw)<0
          || affected.some(entry=>[entry.sales,entry.cost].some(value=>finite(value)&&value<0))) return plans;
      }
      if (action.type === 'total' && !canEditCollectionTotal(state.entries, action.field)) return plans;
      const entries = action.type === 'business'
        ? editBusinessDetail(state.entries, action.name, action.field, action.raw)
        : editBusinessTotal(state.entries, action.field, action.raw);
      const origins = structuredClone(state.origins);
      const affected = action.type === 'business' ? [action.name] : action.names;
      for (const name of affected) {
        const token = ownName(name), own = { ...origins[token], [action.field]:
          action.type === 'business' && action.origin ? { ...manual, origin: action.origin } : manual };
        if (action.field === 'sales' || action.field === 'margin') delete own.cost;
        if (action.field === 'cost') own.margin = { ...manual, origin: 'Margen derivado del costo editado mediante las reglas originales.' };
        origins[token] = own;
      }
      month = { ...previous, edited: { entries, origins },
        totals: action.type === 'total' ? { [action.field]: action.raw } : {} };
    }
    next = { ...draft, months: { ...draft.months, [action.period]: month } };
  }
  return { ...plans, [key]: next };
}
export function collectionAssumptions(scope: CollectionPlanningScope, draft: CollectionPlanningDraft,
  stockSource?: AggregateStockSource | null, distribution?: StockDistribution): AdoptedCollectionAssumptions {
  const opening = draft.openingBase && !draft.openingManual
    ? { value: acceptedOpeningCurrent(draft.openingBase, stockSource, distribution, scope.collection) ? draft.openingBase.value : null,
      status: 'adoptado' as const, origin: draft.openingBase.origin + ' No es stock observado.'
        + (acceptedOpeningCurrent(draft.openingBase, stockSource, distribution, scope.collection) ? '' : ' Distribución invalidada: revisa total, referencia o participación.') }
    : draft.opening !== '' ? { value: amount(draft.opening), ...manual } : undefined;
  return { scope: { ...scope }, ...(opening ? { opening } : {}),
    months: Object.fromEntries(Array.from({ length: 12 }, (_, i) => {
      const period = scope.year + '-' + (i + 1), row = draft.months[period], state = row?.edited ?? row?.base;
      return [period, {
        ...(row?.receipt !== undefined ? { receipts: { value: amount(row.receipt), ...manual,
          ...(row.receiptOrigin ? { origin: row.receiptOrigin } : {}),
          ...(row.receiptBase?.reference ? { reference: { ...row.receiptBase.reference },
            origin: manual.origin + ' Modifica una referencia histórica previamente adoptada.' } : {}) } }
          : row?.receiptBase ? { receipts: { ...row.receiptBase } } : row?.simulationBase?.receipts ? {receipts:{...row.simulationBase.receipts}} : {}),
        ...(row?.adjustment !== undefined ? {adjustments:{value:amount(row.adjustment),...manual,
          origin:'Ajuste mensual manual del escenario; admite valores positivos, negativos y cero.'}}
          : draft.zeroAdjustments ? { adjustments: { value: 0, status: 'adoptado' as const,
          origin: 'Decisión explícita del planificador: sin ajustes futuros. La fila mantiene el residual del motor original.' } }
          : row?.simulationBase?.adjustments ? {adjustments:{...row.simulationBase.adjustments}} : {}),
        businesses: [...new Set([...(state?.entries.map(entry=>entry.name)??[]),...(row?.simulationBase?.businesses?.map(entry=>entry.name)??[])])].map(name=>{
          const entry=state?.entries.find(entry=>entry.name===name),origins=state?.origins[ownName(name)]??{};
          const generated=row?.simulationBase?.businesses?.find(entry=>entry.name===name);
          const field=(field:BusinessField):ExplicitPlanningAmount|undefined=>{
            const origin=origins[field];
            if(origin)return{value:entry?.[field]??null,...origin};
            if(field==='margin')return undefined;
            if(field==='cost'&&(origins.sales||origins.margin||origins.cost))return undefined;
            return generated?.[field];
          };
          return{name,sales:field('sales'),margin:field('margin'),cost:field('cost')};
        }),
      }];
    })) };
}
/** Translate prepared values to the existing business helpers and ordinary engine; no formulas here. */
export function collectionEngineInputs(prepared: PreparedCollectionSource, draft: CollectionPlanningDraft) {
  const businessMonths: BusinessMonthPlans = {}, receipts: Record<string, number | null> = {}, adjustments: Record<string, number | null> = {};
  const rawReceipts: Record<string, string> = {}, monthlySales: Record<string, string> = {},
    monthlyMargins: Record<string, string> = {}, monthlyCosts: Record<string, string> = {};
  for (const month of prepared.months) {
    const period = month.year + '-' + month.month, stored = draft.months[period]?.edited ?? draft.months[period]?.base;
    businessMonths[period] = month.businesses.map(row => {
      const raw = stored?.entries.find(entry => entry.name === row.name);
      let entry: BusinessPlanEntry = { name: row.name, sales: row.sales.value, margin: row.margin.value, cost: null };
      if (prepared.commercial?.version === 'distribucion-v1' && row.cost.status === 'estimado') {
        // Preserve V1's effective allocated cost, including signed cost and zero-sales cost.
        entry.cost = row.cost.value;
      } else if (row.cost.status === 'manual' || row.cost.status === 'adoptado' || row.cost.status === 'supuesto') {
        entry = editBusinessDetail([entry], entry.name, 'cost', row.cost.value === null ? '' : String(row.cost.value))[0];
      } else if (raw && raw.sales === row.sales.value && raw.margin === row.margin.value) {
        // Reuse the authoritative helper result, including zero-sale businesses with a non-calculable margin.
        entry.cost = raw.cost;
      } else if (row.sales.value !== null) {
        // A margin derived from a manual cost can lie outside 0–100%; preserve the original sale-edit rule.
        entry.cost = editBusinessDetail([entry], entry.name, 'sales', String(row.sales.value))[0].cost;
      }
      return { ...entry, ...(raw?.drafts ? { drafts: { ...raw.drafts } } : {}) };
    });
    receipts[period] = month.receipts.value;
    adjustments[period] = month.adjustments.value;
    if (draft.months[period]?.receipt !== undefined) rawReceipts[period] = draft.months[period].receipt!;
    const totals = draft.months[period]?.totals;
    if (totals?.sales !== undefined) monthlySales[period] = totals.sales;
    if (totals?.margin !== undefined) monthlyMargins[period] = totals.margin;
    if (totals?.cost !== undefined) monthlyCosts[period] = totals.cost;
  }
  const inputs: SimulationInputs = {
    period: { startYear: prepared.scope.year, endYear: prepared.scope.year },
    growth: null, margin: null, manualOpening: prepared.opening.value, salesBases: {}, receipts, adjustments,
    businessTotals: Object.fromEntries(Object.entries(businessMonths).map(([period, entries]) => [period, businessPlanTotals(entries)])),
  };
  const context: ProjectionContext = { base: null, baseWarnings: [], salesReferences: {}, receiptReferences: {}, suggestedMargin: null, marginMonths: 0 };
  return { inputs, context, businessMonths, rawReceipts, monthlySales, monthlyMargins, monthlyCosts };
}
