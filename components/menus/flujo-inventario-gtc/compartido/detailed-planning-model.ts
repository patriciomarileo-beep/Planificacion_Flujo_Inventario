import { simulateInventory } from './projection-model';
import type { SimulationInputs } from './projection-model';
import type { GtcSelection } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { historicalSuggestion } from './historical-planning-base';
import type { HistoricalApplication, HistoricalPlanField, HistoricalPlanOrigin } from './historical-planning-base';
import type { GtcHistoryResponse } from './gtc-history-model';
import { businessPlanTotals, editBusinessDetail, editBusinessTotal } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import type { BusinessPlanEntry } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import { proposalEntryOrigin } from './business-planning-proposal';
import type { BusinessPlanningProposal } from './business-planning-proposal';

export interface DetailedScope extends GtcSelection { brand: string; className: string; year: number }
export type DetailedField = 'sales' | 'margin' | 'receipts' | 'adjustments';
export interface DetailedDraft {
  scope: DetailedScope;
  opening: string;
  openingMode?: 'manual' | 'previous';
  months: Record<number, Partial<Record<DetailedField, string>>>;
  historyOrigins?: Record<number, Partial<Record<HistoricalPlanField, HistoricalPlanOrigin>>>;
  lastHistoryApplication?: HistoricalApplication;
  businessMonths?: Record<number, BusinessPlanEntry[]>;
  businessOrigins?: Record<number, Record<string, string>>;
  lastBusinessApplication?: { months: Array<{ month: number; before: { months: Partial<DetailedDraft['months']>;
    historyOrigins: Partial<NonNullable<DetailedDraft['historyOrigins']>>; businessMonths: Partial<NonNullable<DetailedDraft['businessMonths']>>;
    businessOrigins: Partial<NonNullable<DetailedDraft['businessOrigins']>> }; after: string }> };
}
export type DetailedPlans = Record<string, DetailedDraft>;
export type DetailedAction = { scope: DetailedScope } & (
  { type: 'opening'; value: string } | { type: 'previous-opening' } |
  { type: 'edit'; month: number; field: DetailedField; value: string } |
  { type: 'reset-month'; month: number } |
  { type: 'adopt-history'; data: GtcHistoryResponse; months: number[]; acknowledgeWarnings: boolean; replaceExisting: boolean; application: string } |
  { type: 'undo-history' } |
  { type: 'edit-business'; month: number; name: string | null; field: 'sales' | 'margin'; value: string; names: Array<string | null> } |
  { type: 'adopt-business'; proposal: BusinessPlanningProposal; months: number[]; replaceExisting: boolean } |
  { type: 'undo-business' }
);
export const detailedFamilyKey = (scope: DetailedScope) => JSON.stringify([
  scope.brand, scope.className, scope.collection, scope.gender, scope.type,
]);
export const detailedPlanKey = (scope: DetailedScope) => JSON.stringify([detailedFamilyKey(scope), scope.year]);
const monthState = (draft: DetailedDraft, month: number) => ({ months: { [month]: draft.months[month] },
  historyOrigins: { [month]: draft.historyOrigins?.[month] }, businessMonths: { [month]: draft.businessMonths?.[month] },
  businessOrigins: { [month]: draft.businessOrigins?.[month] } });
export function detailedPlansReducer(state: DetailedPlans, action: DetailedAction): DetailedPlans {
  const key = detailedPlanKey(action.scope);
  const previous = state[key] ?? { scope: { ...action.scope }, opening: '', months: {} };
  if (action.type === 'opening') return { ...state, [key]: { ...previous, opening: action.value, openingMode: 'manual' } };
  if (action.type === 'previous-opening') return { ...state, [key]: { ...previous, openingMode: 'previous' } };
  if (action.type === 'adopt-business') {
    if (detailedPlanKey(action.proposal.scope) !== key) return state;
    const next: DetailedDraft = { ...previous, months: { ...previous.months }, historyOrigins: { ...previous.historyOrigins },
      businessMonths: { ...previous.businessMonths }, businessOrigins: { ...previous.businessOrigins } };
    const patches: NonNullable<DetailedDraft['lastBusinessApplication']>['months'] = [];
    for (const month of new Set(action.months)) {
      const proposal = action.proposal.months.find(row => row.month === month);
      const defined = previous.months[month]?.sales !== undefined || previous.months[month]?.margin !== undefined || previous.businessMonths?.[month];
      if (!proposal || proposal.warnings.length || !proposal.entries.some(entry => entry.status === 'Estimado') || defined && !action.replaceExisting) continue;
      const before = monthState(previous, month);
      next.businessMonths![month] = proposal.entries.map(entry => {
        const margin = entry.margin !== null && Number.isFinite(entry.margin) && entry.margin >= 0 && entry.margin <= 100 ? entry.margin : null;
        const sales = entry.status === 'Estimado' && entry.sales !== null && Number.isFinite(entry.sales) && entry.sales >= 0 ? entry.sales : null;
        const priced = editBusinessDetail([{ name: entry.name, sales: null, cost: null, margin }], entry.name, 'sales', sales === null ? '' : String(sales))[0];
        return { name: entry.name, sales, margin, cost: priced.cost };
      });
      next.businessOrigins![month] = Object.fromEntries(proposal.entries.map(entry => [JSON.stringify(entry.name), proposalEntryOrigin(action.proposal, month, entry)]));
      const raw = { ...next.months[month] }; delete raw.sales; delete raw.margin; next.months[month] = raw;
      delete next.historyOrigins![month];
      patches.push({ month, before, after: JSON.stringify(monthState(next, month)) });
    }
    if (!patches.length) return state;
    next.lastBusinessApplication = { months: patches }; return { ...state, [key]: next };
  }
  if (action.type === 'undo-business') {
    if (!previous.lastBusinessApplication) return state;
    const next: DetailedDraft = { ...previous, months: { ...previous.months }, historyOrigins: { ...previous.historyOrigins },
      businessMonths: { ...previous.businessMonths }, businessOrigins: { ...previous.businessOrigins }, lastBusinessApplication: undefined };
    for (const patch of previous.lastBusinessApplication.months) {
      if (JSON.stringify(monthState(previous, patch.month)) !== patch.after) continue;
      for (const field of ['months', 'historyOrigins', 'businessMonths', 'businessOrigins'] as const) {
        const entries = next[field] as Record<number, unknown>;
        const value = patch.before[field]?.[patch.month];
        if (value === undefined) delete entries[patch.month]; else entries[patch.month] = value;
      }
    }
    return { ...state, [key]: next };
  }
  if (action.type === 'edit-business') {
    if (!Number.isInteger(action.month) || action.month < 1 || action.month > 12) return state;
    if (!previous.businessMonths?.[action.month] && (previous.months[action.month]?.sales !== undefined || previous.months[action.month]?.margin !== undefined)) return state;
    const entries = previous.businessMonths?.[action.month] ?? [...new Set(action.names)].map(name => ({ name, sales: null, margin: null, cost: null }));
    if (!entries.some(entry => entry.name === action.name)) return state;
    return { ...state, [key]: { ...previous, businessMonths: { ...previous.businessMonths,
      [action.month]: editBusinessDetail(entries, action.name, action.field, action.value) },
      businessOrigins: { ...previous.businessOrigins, [action.month]: { ...previous.businessOrigins?.[action.month],
        [JSON.stringify(action.name)]: 'Planificado · Edición manual por negocio. ' + (previous.businessOrigins?.[action.month]?.[JSON.stringify(action.name)] ?? 'Sin base adoptada.') } } } };
  }
  if (action.type === 'adopt-history') {
    const months = { ...previous.months }, historyOrigins = { ...previous.historyOrigins };
    const patches: HistoricalApplication['patches'] = [];
    let skipped = 0;
    for (const month of new Set(action.months)) {
      if (!Number.isInteger(month) || month < 1 || month > 12) continue;
      const suggestion = historicalSuggestion(action.scope, action.data, month);
      if (previous.businessMonths?.[month] || !suggestion.valid || (suggestion.warnings.length > 0 && !action.acknowledgeWarnings)) { skipped++; continue; }
      for (const field of ['sales', 'margin'] as const) {
        const before = months[month]?.[field];
        // A deliberately cleared field is also a manual decision.
        if (before !== undefined && !action.replaceExisting) { skipped++; continue; }
        const amount = suggestion[field]!;
        const after = String(amount);
        patches.push({ month, field, before, beforeOrigin: historyOrigins[month]?.[field], after });
        months[month] = { ...months[month], [field]: after };
        historyOrigins[month] = { ...historyOrigins[month], [field]: {
          application: action.application, reference: { ...action.data.filters }, sourceYear: action.data.filters.year,
          sourceMonth: month, table: action.data.table, sourceModifiedAt: action.data.sourceModifiedAt,
          snapshotTime: action.data.snapshotTime, observedValue: amount, warnings: [...suggestion.warnings],
        } };
      }
    }
    if (!patches.length) return state;
    return { ...state, [key]: { ...previous, months, historyOrigins,
      lastHistoryApplication: { id: action.application, patches, skipped } } };
  }
  if (action.type === 'undo-history') {
    const application = previous.lastHistoryApplication;
    if (!application) return state;
    const months = { ...previous.months }, historyOrigins = { ...previous.historyOrigins };
    for (const patch of application.patches) {
      if (historyOrigins[patch.month]?.[patch.field]?.application !== application.id
        || months[patch.month]?.[patch.field] !== patch.after) continue;
      const values = { ...months[patch.month] }, origins = { ...historyOrigins[patch.month] };
      if (patch.before === undefined) delete values[patch.field]; else values[patch.field] = patch.before;
      if (patch.beforeOrigin === undefined) delete origins[patch.field]; else origins[patch.field] = patch.beforeOrigin;
      if (Object.keys(values).length) months[patch.month] = values; else delete months[patch.month];
      historyOrigins[patch.month] = origins;
    }
    return { ...state, [key]: { ...previous, months, historyOrigins, lastHistoryApplication: undefined } };
  }
  if (!Number.isInteger(action.month) || action.month < 1 || action.month > 12) return state;
  if (action.type === 'edit' && (action.field === 'sales' || action.field === 'margin') && previous.businessMonths?.[action.month]) {
    const entries = previous.businessMonths[action.month];
    // An incomplete or zero business basis must never trigger the library's equal-parts fallback.
    const totals = businessPlanTotals(entries);
    if (action.field === 'sales' && (totals.sales === null || totals.sales <= 0)) return state;
    return { ...state, [key]: { ...previous, businessMonths: { ...previous.businessMonths,
      [action.month]: editBusinessTotal(entries, action.field, action.value) }, businessOrigins: { ...previous.businessOrigins,
      [action.month]: Object.fromEntries(entries.map(entry => [JSON.stringify(entry.name), 'Planificado · Total editado manualmente; redistribuido con las reglas existentes de Patricio. ' + (previous.businessOrigins?.[action.month]?.[JSON.stringify(entry.name)] ?? '')])) } } };
  }
  const months = { ...previous.months };
  const historyOrigins = { ...previous.historyOrigins };
  if (action.type === 'reset-month') delete months[action.month];
  else months[action.month] = { ...months[action.month], [action.field]: action.value };
  if (action.type === 'reset-month') delete historyOrigins[action.month];
  else if (action.field === 'sales' || action.field === 'margin') {
    const origin = { ...historyOrigins[action.month] }; delete origin[action.field]; historyOrigins[action.month] = origin;
  }
  const businessMonths = { ...previous.businessMonths }, businessOrigins = { ...previous.businessOrigins };
  if (action.type === 'reset-month') { delete businessMonths[action.month]; delete businessOrigins[action.month]; }
  return { ...state, [key]: { ...previous, months, historyOrigins, businessMonths, businessOrigins } };
}

const number = (raw: string | undefined): number => raw === undefined || raw.trim() === '' ? Number.NaN : Number(raw);
export function simulateDetailedPlan(plans: DetailedPlans, scope: DetailedScope) {
  // Only contiguous years of the exact same selection participate in carry-forward.
  let startYear = scope.year, endYear = scope.year;
  const entry = (year: number) => plans[detailedPlanKey({ ...scope, year })];
  while (startYear > 2000 && entry(startYear - 1)) startYear--;
  while (endYear < 2100 && entry(endYear + 1)) endYear++;
  const monthlySales: Record<string, number> = {}, monthlyMargins: Record<string, number> = {};
  const receipts: Record<string, number> = {}, adjustments: Record<string, number> = {};
  const openingOverrides: Record<number, number | null> = {};
  const businessTotals: Record<string, ReturnType<typeof businessPlanTotals>> = {};
  for (let year = startYear; year <= endYear; year++) {
    const yearDraft = entry(year);
    for (const [month, entries] of Object.entries(yearDraft?.businessMonths ?? {})) businessTotals[`${year}-${month}`] = businessPlanTotals(entries);
    if (yearDraft?.openingMode === 'manual' || (yearDraft?.openingMode !== 'previous' && yearDraft?.opening.trim())) {
      const value = number(yearDraft.opening);
      openingOverrides[year] = Number.isFinite(value) && value >= 0 ? value : null;
    }
    for (let month = 1; month <= 12; month++) {
      const draft = entry(year)?.months[month], key = `${year}-${month}`;
      if (!draft) continue;
      if (draft.sales !== undefined) monthlySales[key] = number(draft.sales);
      if (draft.margin !== undefined) monthlyMargins[key] = number(draft.margin);
      if (draft.receipts !== undefined) receipts[key] = number(draft.receipts);
      if (draft.adjustments !== undefined) adjustments[key] = number(draft.adjustments);
    }
  }
  const opening = number(entry(startYear)?.opening);
  const inputs: SimulationInputs = { localPlan: { startYear, endYear, openingOverrides, businessTotals }, growth: null, margin: null,
    manualOpening: Number.isFinite(opening) && opening >= 0 ? opening : null,
    salesBases: {}, monthlySales, monthlyMargins, receipts, adjustments };
  const context = { base: null, baseWarnings: [], salesReferences: {}, receiptReferences: {}, suggestedMargin: null, marginMonths: 0 };
  const simulation = simulateInventory(context, inputs);
  const rows = simulation.months.filter(row => row.year === scope.year);
  return { ...simulation, rows, context, inheritedOpening: startYear < scope.year && !Object.hasOwn(openingOverrides, scope.year),
    hasPreviousPlan: Boolean(entry(scope.year - 1)),
    draft: entry(scope.year), opening: rows[0]?.opening ?? null };
}
