'use client';

import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { provisionalSalesBase, toolboxMarginBase } from '@/lib/menus/flujo-inventario/compartido/inventory-budget';
import type { MissingMarginChoice, SalesSource } from '@/lib/menus/flujo-inventario/compartido/inventory-budget';
import type { SalesMarginBases, SourcedSalesValues } from '@/lib/menus/flujo-inventario/compartido/flujo-inventario-sales';
import { ALL_CLASSES_LABEL, ALL_CLASSES_VALUE } from '@/lib/menus/flujo-inventario/compartido/inventory-history-filter';
import { TOTAL_BRAND_VALUE } from '@/lib/menus/flujo-inventario/compartido/inventory-brand-plan';
import { monthlySheetCommercialData } from './monthly-sheet-commercial-data';
import type { CommercialMonth } from './monthly-sheet-commercial-data';
import type { AnnualInventoryPlan } from '@/lib/menus/flujo-inventario/compartido/inventory-annual-plan';
import type { AnnualPlanVersion } from '@/lib/menus/flujo-inventario/compartido/inventory-annual-plan-version';
import { versionAccountingSource } from '../planificacion/monthly-plan-version-grid';
import type { InventoryReceiptsResponse } from '@/lib/menus/flujo-inventario/compartido/inventory-receipts';
import { businessPlanTotals, editBusinessDetail, editBusinessTotal } from '@/lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import type { BusinessField, BusinessMonthPlans, BusinessPlanEntry } from '@/lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import type { InventoryMonth } from './demo-data';
import { buildProjectionContext, simulateInventory } from './projection-model';
import type { ScenarioMonth } from './projection-model';
import type { AccountingMarginResponse } from '@/lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import { scenarioYearMonths } from './scenario-year';
import { VersionedPlanificacionFlujoInventario as PlanificacionFlujoInventario } from '../planificacion/flujo-inventario-planificacion';
import { DashboardFlujoInventario } from '../reporteria/flujo-inventario-dashboard';
import { collectionPurchasesFromMonthlyPlan } from '../reporteria/collection-purchases-plan';
import { ToolboxMarginControls } from './toolbox-margin-controls';
import { useInventoryBudget } from './use-inventory-budget';
import { useAnnualInventoryPlan } from './use-annual-inventory-plan';
import { useBrandAnnualPlans } from './use-brand-annual-plans';
import { brandCommercialPlan } from './brand-commercial-plan';
import { brandMonthlyCalendars } from './brand-monthly-calendars';
import type { ClassHistoryCalendar } from './brand-monthly-calendars';
import { useToolboxSales } from './use-toolbox-sales';
import { useAccountingMargin } from './use-accounting-margin';
import { deriveSavedRoyalties, withRoyaltyOverrides } from '../planificacion/royalty-override';
import { showRoyalty } from '@/lib/menus/flujo-inventario/planificacion/royalty-visibility';
import { useInventoryReceipts } from './use-inventory-receipts';
import { collectionDraftKey, collectionMonthTotal, effectiveCollectionResponse } from '../planificacion/receipt-collection-editing';
import type { CollectionDrafts } from '../planificacion/receipt-collection-editing';
import { useCollectionPurchases } from './use-collection-purchases';
import { planningFetch } from './planning-data-cache';
import { usePlanningRevision } from './use-planning-cache';
import { createReceiptPlan, receiptPlanReducer } from './inventory-target-model';
import { LoadingStatus } from './loading-status';
import styles from './flujo-inventario.module.css';

interface Props {
  readOnly?: boolean;
  active: boolean;
  brand: string;
  className: string;
  historicalYears: number[];
  selectedYear: number;
  catalogLoading: boolean;
  catalogError: string | null;
  view: 'planning' | 'dashboard';
  onEditsChange?: (hasEdits: boolean) => void;
  saveRequestRef?: RefObject<(() => Promise<boolean>) | null>;
  onConsolidation?: (value: ConsolidationSnapshot) => void;
}

export interface ConsolidationSnapshot { brand: string; months: ScenarioMonth[] | null; accountingMargin: AccountingMarginResponse | null; error: string | null;
  comparisons?: Record<number, ScenarioMonth[]>; budget?: readonly CommercialMonth[]; budgetExecutionDate?: string | null; royaltyOverrides?: Record<string, string>;
  reportingInput?: { plans: AnnualInventoryPlan[]; receipts: InventoryReceiptsResponse | null;
    classMonths: Array<{ className: string; months: ScenarioMonth[] }> } }

interface HistoryResponse {
  source: 'bigquery';
  rows: Array<Omit<InventoryMonth, 'source' | 'margin'>>;
  classes?: Array<{ className: string; rows: HistoryResponse['rows'] }>;
  warnings: string[];
}
const parse = (raw: string, min: number, max: number): number | null => {
  if (raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= min && value <= max ? value : null;
};
const numericOverrides = (raw: Record<string, string>): Record<string, number> => Object.fromEntries(
  Object.entries(raw).map(([key, value]) => [key, value.trim() === '' ? Number.NaN : Number(value)]),
);

export function ProyeccionesFlujoInventario({ active, brand, className, historicalYears, selectedYear, catalogLoading, catalogError, view, onEditsChange, saveRequestRef, onConsolidation, readOnly = false }: Props) {
  const allClasses = className === TOTAL_BRAND_VALUE;
  const currentYear = new Date().getFullYear();
  const budgetYear = currentYear + 1;
  const [history, setHistory] = useState<InventoryMonth[]>([]);
  const [classHistory, setClassHistory] = useState<ClassHistoryCalendar[]>([]);
  const [loadedKey, setLoadedKey] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [growth] = useState('0');
  const [marginOverride, setMarginOverride] = useState<string | null>(null);
  const [manualOpening] = useState('');
  const [salesBases] = useState<Record<number, string>>({});
  const [receiptPlan, dispatchReceipts] = useReducer(receiptPlanReducer, undefined, createReceiptPlan);
  const [invalidSheetDraft, setInvalidSheetDraft] = useState(false);
  const [restoredVersion, setRestoredVersion] = useState<{ version: AnnualPlanVersion; revision: number } | null>(null);
  const [monthlySales, setMonthlySales] = useState<Record<string, string>>({});
  const [monthlyMargins, setMonthlyMargins] = useState<Record<string, string>>({});
  const [monthlyCosts, setMonthlyCosts] = useState<Record<string, string>>({});
  const [monthlyRoyalties, setMonthlyRoyalties] = useState<Record<string, string>>({});
  const [salesMarginBases, setSalesMarginBases] = useState<SalesMarginBases>({});
  const [businessMonths, setBusinessMonths] = useState<BusinessMonthPlans>({});
  const [collectionDrafts, setCollectionDrafts] = useState<CollectionDrafts>({});
  const [comparisonYears, setComparisonYears] = useState<number[]>([]);
  const [marginSource] = useState<SalesSource>('history');
  const [showToolboxReference, setShowToolboxReference] = useState(false);
  const [showToolboxMarginReference, setShowToolboxMarginReference] = useState(false);
  const [missingMarginChoice, setMissingMarginChoice] = useState<MissingMarginChoice>('pending');
  const [missingManualMargin, setMissingManualMargin] = useState('');
  // All-class calendars and reporting use their own sourced sales and do not consume this budget baseline.
  const toolbox = useInventoryBudget(active && !catalogLoading && !catalogError && !(allClasses && (onConsolidation || view === 'dashboard')), brand, className);
  const collectionPurchases = useCollectionPurchases(active && view === 'dashboard' && !catalogLoading && !catalogError, brand, className, selectedYear);
  const nextYearBudget = toolbox.budget?.year === budgetYear ? toolbox.budget : null;
  const priorPlanYears = Array.from({ length: Math.max(0, selectedYear - 2026) }, (_, index) => 2026 + index);
  const comparisonSourceYears = [...new Set([...historicalYears, ...priorPlanYears, selectedYear - 1, selectedYear - 2])]
    .filter(year => year >= 2024 && year < selectedYear).sort((a, b) => a - b).slice(-9);
  const receiptYears = [...new Set([...comparisonSourceYears, selectedYear, selectedYear + 1])].filter(year => year >= 2024 && year <= 2100)
    .sort((a, b) => a - b).slice(-10);
  const sourcedReceipts = useInventoryReceipts(active && !catalogLoading && !catalogError, brand, className, receiptYears);
  const sourcedSales = useToolboxSales(active && !catalogLoading && !catalogError, brand, className, selectedYear, priorPlanYears);
  const accountingMargin = useAccountingMargin(active && !catalogLoading && !catalogError, brand, className, selectedYear);
  // Only visible royalty rows need their separate Toolbox query.
  const royalty = useAccountingMargin(active && !onConsolidation && view === 'planning' && !catalogLoading && !catalogError
    && showRoyalty(brand, className), brand, className, selectedYear, 'royalty');
  const sales2024 = useToolboxSales(active && !catalogLoading && !catalogError, brand, className, 2024);
  const sales2025 = useToolboxSales(active && !catalogLoading && !catalogError, brand, className, 2025);
  const previousSales = useToolboxSales(active && !catalogLoading && !catalogError, brand, className, selectedYear - 1);
  const olderSales = useToolboxSales(active && !catalogLoading && !catalogError, brand, className, selectedYear - 2);
  const brandPlans = useBrandAnnualPlans(active && allClasses && !catalogLoading && !catalogError, brand, selectedYear, comparisonSourceYears);
  const consolidated = brandCommercialPlan(brand, allClasses ? brandPlans.plans : [],
    [...sales2024.responses, ...sales2025.responses, ...previousSales.responses, ...olderSales.responses, ...sourcedSales.responses], sourcedSales.boundary);
  const allSourcedSales = { ...sales2024.values, ...sales2025.values, ...previousSales.values, ...olderSales.values, ...sourcedSales.values, ...consolidated.sales };
  const allSourcedCosts = { ...sales2024.costValues, ...sales2025.costValues, ...previousSales.costValues, ...olderSales.costValues, ...sourcedSales.costValues, ...consolidated.costs };
  const allSourcedMargins = { ...sales2024.marginValues, ...sales2025.marginValues, ...previousSales.marginValues, ...olderSales.marginValues, ...sourcedSales.marginValues, ...consolidated.margins };
  const refreshSales = () => { sourcedSales.retry(); sales2024.retry(); sales2025.retry(); previousSales.retry(); olderSales.retry(); };
  const receipts = receiptPlan.values;
  const draftSignature = JSON.stringify({ growth, marginOverride, manualOpening, salesBases, receipts,
    monthlySales, monthlyMargins, monthlyCosts, monthlyRoyalties, salesMarginBases, businessMonths, collectionDrafts, marginSource, missingMarginChoice, missingManualMargin, restoredVersion: restoredVersion && [restoredVersion.version.id, restoredVersion.revision] });
  const annualPlan = useAnnualInventoryPlan(active && !allClasses && !catalogLoading && !catalogError, brand, className, selectedYear, draftSignature,
    comparisonSourceYears);
  const restoredMonths = useMemo(() => restoredVersion?.version.months.map(month => ({ ...month,
    receiptsOrigin: 'Supuesto manual · Recuperado de versión · ' + month.receiptsOrigin })) ?? null, [restoredVersion]);
  const baseSavedMonths = useMemo(() => restoredMonths ? [...annualPlan.savedMonths.filter(month => month.year !== selectedYear), ...restoredMonths] : annualPlan.savedMonths,
    [annualPlan.savedMonths, restoredMonths, selectedYear]);
  const effectiveReceipts = sourcedReceipts.response ? effectiveCollectionResponse(sourcedReceipts.response, selectedYear, baseSavedMonths, collectionDrafts) : null;
  const restoredMonthKeys = useMemo(() => new Set(restoredMonths?.map(month => `${month.year}-${month.month}`) ?? []), [restoredMonths]);
  const effectiveBusinessMonths = useMemo<BusinessMonthPlans>(() => ({
    ...Object.fromEntries(baseSavedMonths.filter(month => month.businessDetails?.length)
      .map(month => [`${month.year}-${month.month}`, month.businessDetails!])), ...businessMonths,
  }), [baseSavedMonths, businessMonths]);

  const yearsKey = historicalYears.join(',');
  const historyRevision = usePlanningRevision('history');
  const historySelection = `${brand}|${className}|${yearsKey}`;
  const queryKey = `${historySelection}|${historyRevision}`;
  const hasHistory = loadedKey.slice(0, loadedKey.lastIndexOf('|')) === historySelection;
  useEffect(() => {
    if (!active || !brand || !className || yearsKey === '' || loadedKey === queryKey) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    Promise.all(yearsKey.split(',').map(async (year) => {
      const params = new URLSearchParams({ marca: brand, clase: allClasses ? ALL_CLASSES_VALUE : className, anio: year });
      if (allClasses) params.set('desglose', 'clases');
      const response = await planningFetch(`/api/inventory-history?${params}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || `No se pudo consultar el año ${year}.`);
      if (body.source !== 'bigquery' || !Array.isArray(body.rows)) throw new Error('Respuesta histórica inválida.');
      if (allClasses && !Array.isArray(body.classes)) throw new Error('El histórico no contiene el desglose por clase. Vuelve a consultar los filtros.');
      return { year, body: body as HistoryResponse };
    }))
      .then((results) => {
        if (controller.signal.aborted) return;
        setHistory(results.flatMap(({ body }) => body.rows.map((row) => ({ ...row, sales: row.sales ?? 0, margin: 0, source: 'bigquery' as const }))));
        setClassHistory(results.flatMap(({ body }) => (body.classes ?? []).map(group => ({ className: group.className,
          rows: group.rows.map(row => ({ ...row, sales: row.sales ?? 0, margin: 0, source: 'bigquery' as const })),
        }))));
        setLoadedKey(queryKey);
        setLoading(false);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'No se pudo leer el histórico.');
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [active, brand, className, allClasses, yearsKey, loadedKey, queryKey]);

  const context = useMemo(() => buildProjectionContext(history), [history]);
  const inputs = useMemo(() => ({
    throughYear: Math.min(selectedYear + 1, 2100),
    growth: parse(growth, -100, 200),
    margin: marginOverride === null ? context.suggestedMargin : parse(marginOverride, 0, 100),
    manualMargin: marginOverride !== null,
    manualOpening: parse(manualOpening, 0, Number.MAX_SAFE_INTEGER),
    salesBases: Object.fromEntries(Object.entries(salesBases).map(([key, value]) => [Number(key), value.trim() === '' ? Number.NaN : Number(value)])),
    receipts: numericOverrides(receipts),
    adjustments: {},
    monthlySales: numericOverrides(monthlySales),
    monthlyMargins: numericOverrides(monthlyMargins),
    monthlyCosts: numericOverrides(monthlyCosts),
    salesMarginBases,
    savedMonths: baseSavedMonths,
    restoredMonthKeys,
    businessTotals: Object.fromEntries(Object.entries(effectiveBusinessMonths).map(([key, entries]) => [key, businessPlanTotals(entries)])),
    sourcedSales: allSourcedSales,
    sourcedCosts: allSourcedCosts,
    sourcedMargins: allSourcedMargins,
    sourcedReceipts: sourcedReceipts.values,
    yearSalesBase: provisionalSalesBase(toolbox.budget, currentYear),
    yearMarginBase: marginSource === 'toolbox' ? { ...toolboxMarginBase(nextYearBudget, {
      choice: missingMarginChoice, historical: context.suggestedMargin, manual: parse(missingManualMargin, 0, 100),
      generalOverride: marginOverride === null ? undefined : parse(marginOverride, 0, 100),
    }), year: budgetYear } : undefined,
  }), [selectedYear, growth, marginOverride, manualOpening, salesBases, receipts, monthlySales, monthlyMargins, monthlyCosts, salesMarginBases, allSourcedSales, allSourcedCosts, allSourcedMargins, sourcedReceipts.values, context, marginSource, toolbox.budget, nextYearBudget, currentYear, budgetYear, missingMarginChoice, missingManualMargin, baseSavedMonths, restoredMonthKeys, effectiveBusinessMonths]);
  const baseSimulation = useMemo(() => simulateInventory(context, inputs), [context, inputs]);
  const comparisonSourceYearsKey = comparisonSourceYears.join(',');
  const classCalendars = useMemo(() => allClasses ? brandMonthlyCalendars({ brand, years: [...comparisonSourceYears, selectedYear, Math.min(selectedYear + 1, 2100)],
    history: classHistory, plans: brandPlans.plans, receipts: sourcedReceipts.response, boundary: sourcedSales.boundary,
    missingAsZero: true,
    sources: [...sales2024.responses, ...sales2025.responses, ...previousSales.responses, ...olderSales.responses, ...sourcedSales.responses],
  }) : { classes: [], months: [] }, [allClasses, brand, comparisonSourceYearsKey, selectedYear, classHistory, brandPlans.plans,
    sourcedReceipts.response, sourcedSales.boundary.year, sourcedSales.boundary.month, sales2024.responses, sales2025.responses,
    previousSales.responses, olderSales.responses, sourcedSales.responses]);
  const simulation = allClasses ? { ...baseSimulation, months: classCalendars.months } : baseSimulation;
  const selectedMonths = scenarioYearMonths(simulation.months, history, selectedYear, allSourcedSales, allSourcedCosts, allSourcedMargins, sourcedReceipts.values)
    .map(row => allClasses ? { ...row, readOnly: true, sourceLabel: `${ALL_CLASSES_LABEL} de ${brand} · Consolidado de consulta${row.sourceLabel ? ` · ${row.sourceLabel}` : ''}` } : row);
  const royaltyOverrides = { ...Object.fromEntries((restoredMonths ?? annualPlan.plan?.months ?? []).filter(month => month.royaltyOverride !== null && month.royaltyOverride !== undefined)
    .map(month => [`${month.year}-${month.month}`, String(month.royaltyOverride)])), ...monthlyRoyalties };
  const effectiveAccountingMargin = withRoyaltyOverrides(restoredVersion ? versionAccountingSource(restoredVersion.version) : accountingMargin.response, selectedMonths, royaltyOverrides);
  const savedRoyalties = deriveSavedRoyalties(sourcedSales.response && !sourcedSales.error ? restoredMonths ?? annualPlan.plan?.months ?? [] : [], selectedMonths, effectiveAccountingMargin,
    new Set(Object.entries(allSourcedSales as SourcedSalesValues).filter(([, value]) => value.actual).map(([key]) => key)));
  const reportingPurchases = { ...collectionPurchases,
    loading: collectionPurchases.loading || sourcedReceipts.loading,
    error: collectionPurchases.error ?? sourcedReceipts.error,
    retry: () => { if (sourcedReceipts.error) sourcedReceipts.retry(); else collectionPurchases.retry(); },
    response: collectionPurchasesFromMonthlyPlan(collectionPurchases.response, {
      brand, className, year: selectedYear, months: selectedMonths, sourcedReceipts: sourcedReceipts.response,
      classMonths: classCalendars.classes,
      plans: allClasses ? brandPlans.plans : annualPlan.plan ? [annualPlan.plan] : [],
    }) };
  const comparisonUnavailableYears = [...annualPlan.comparisonPendingYears, ...Object.keys(annualPlan.comparisonErrors).map(Number),
    ...(previousSales.loading || previousSales.error ? [selectedYear - 1] : []),
    ...(olderSales.loading || olderSales.error ? [selectedYear - 2] : [])];
  const commercialData = monthlySheetCommercialData({ year: selectedYear, rows: selectedMonths, scenarioMonths: simulation.months,
    history, sourcedSales: allSourcedSales, sourcedCosts: allSourcedCosts, sourcedMargins: allSourcedMargins, budgetSource: sourcedSales.response,
    unavailableYears: comparisonUnavailableYears });
  const incompleteCount = simulation.months.filter((row) => row.closing === null).length;
  const hasEdits = [monthlySales, monthlyMargins, monthlyCosts, monthlyRoyalties, salesMarginBases, businessMonths, collectionDrafts, receipts, salesBases].some((values) => Object.keys(values).length > 0)
    || growth !== '0' || marginOverride !== null || manualOpening !== '' || missingMarginChoice !== 'pending' || missingManualMargin !== '';

  useEffect(() => { onEditsChange?.(invalidSheetDraft || (annualPlan.hasLoaded ? annualPlan.dirty : hasEdits)); }, [invalidSheetDraft, annualPlan.hasLoaded, annualPlan.dirty, hasEdits, onEditsChange]);
  const consolidationError = catalogError || error || (allClasses ? brandPlans.error : annualPlan.readError)
    || sourcedReceipts.error || sourcedSales.error || sales2024.error || sales2025.error || previousSales.error || olderSales.error
    || Object.values(annualPlan.comparisonErrors)[0] || toolbox.error || accountingMargin.error;
  const consolidationLoading = catalogLoading || (allClasses ? brandPlans.loading : !annualPlan.hasLoaded)
    || (yearsKey !== '' && !hasHistory) || sourcedReceipts.loading || sourcedSales.loading || sales2024.loading || sales2025.loading
    || previousSales.loading || olderSales.loading || annualPlan.comparisonPendingYears.length > 0 || toolbox.loading || accountingMargin.loading;
  const consolidationSnapshot: ConsolidationSnapshot = { brand,
    months: active && !consolidationError && !consolidationLoading ? selectedMonths : null,
    accountingMargin: active && !consolidationError && !consolidationLoading ? effectiveAccountingMargin : null,
    comparisons: onConsolidation && active && !consolidationError && !consolidationLoading ? Object.fromEntries(comparisonSourceYears
      .filter(target => target >= selectedYear - 3).map(target => [target,
        scenarioYearMonths(simulation.months, history, target, allSourcedSales, allSourcedCosts, allSourcedMargins, sourcedReceipts.values)])) : undefined,
    budget: onConsolidation && active && !consolidationError && !consolidationLoading ? commercialData.budget : undefined,
    budgetExecutionDate: onConsolidation && active && !consolidationError && !consolidationLoading ? commercialData.budgetExecutionDate : undefined,
    royaltyOverrides: onConsolidation && active && !consolidationError && !consolidationLoading ? Object.fromEntries(
      (allClasses ? [] : annualPlan.savedMonths)
        .filter(month => month.royaltyOverride !== null && month.royaltyOverride !== undefined)
        .map(month => [`${month.year}-${month.month}`, String(month.royaltyOverride)])) : undefined,
    reportingInput: onConsolidation && active && !consolidationError && !consolidationLoading ? {
      plans: allClasses ? brandPlans.plans.filter(plan => plan.year === selectedYear) : annualPlan.plan ? [annualPlan.plan] : [],
      receipts: sourcedReceipts.response ? { ...sourcedReceipts.response,
        months: sourcedReceipts.response.months.filter(month => month.year === selectedYear),
        classes: sourcedReceipts.response.classes?.map(group => ({ ...group, months: group.months.filter(month => month.year === selectedYear) })) } : null,
      classMonths: classCalendars.classes.map(group => ({ ...group, months: group.months.filter(month => month.year === selectedYear) })),
    } : undefined,
    error: active ? consolidationError ?? null : null };
  const consolidationSignature = JSON.stringify(consolidationSnapshot);
  const emittedSignature = useRef('');
  useEffect(() => {
    if (!onConsolidation || !active || emittedSignature.current === consolidationSignature) return;
    emittedSignature.current = consolidationSignature;
    onConsolidation(JSON.parse(consolidationSignature) as ConsolidationSnapshot);
  }, [active, onConsolidation, consolidationSignature]);
  const updateReceipt = (key: string, value: string) => dispatchReceipts({ type: 'edit', key, value });
  const updateReceiptCollection = (month: number, collection: string | null, raw: string) => {
    if (!sourcedReceipts.response) return;
    const next = { ...collectionDrafts, [collectionDraftKey(selectedYear, month, collection)]: raw };
    setCollectionDrafts(next);
    if (raw.trim() !== '' && Number.isFinite(Number(raw)) && Number(raw) >= 0) {
      const total = collectionMonthTotal(effectiveCollectionResponse(sourcedReceipts.response, selectedYear, baseSavedMonths, next), selectedYear, month);
      updateReceipt(`${selectedYear}-${month}`, String(total));
    }
  };
  const resetCost = (key: string) => setMonthlyCosts(current => { const next = { ...current }; delete next[key]; return next; });
  const resetMarginBasis = (key: string) => setSalesMarginBases(current => { const next = { ...current }; delete next[key]; return next; });
  const commitBusinessMonth = (key: string, entries: BusinessPlanEntry[], field?: BusinessField, raw?: string) => {
    const month = selectedMonths.find(month => `${month.year}-${month.month}` === key);
    if (!month || month.readOnly) return;
    const update = (current: Record<string, string>, ownField: BusinessField) => {
      const next = { ...current }; delete next[key];
      if (field === ownField && raw !== undefined) next[key] = raw;
      return next;
    };
    setBusinessMonths(current => ({ ...current, [key]: entries }));
    setMonthlySales(current => update(current, 'sales'));
    setMonthlyMargins(current => update(current, 'margin'));
    setMonthlyCosts(current => update(current, 'cost'));
    resetMarginBasis(key);
  };
  const updateBusiness = (key: string, name: string | null, field: BusinessField, raw: string, entries: BusinessPlanEntry[]) => {
    commitBusinessMonth(key, editBusinessDetail(entries, name, field, raw));
  };
  const updateMonthlySales = (key: string, value: string) => {
    if (effectiveBusinessMonths[key]) {
      commitBusinessMonth(key, editBusinessTotal(effectiveBusinessMonths[key], 'sales', value), 'sales', value); return;
    }
    if (monthlyCosts[key] !== undefined) {
      const previous = selectedMonths.find(row => `${row.year}-${row.month}` === key);
      setSalesMarginBases(current => ({ ...current, [key]: { sales: previous?.sales ?? null, cost: previous?.cost ?? null, manualSales: monthlySales[key] !== undefined } }));
      resetCost(key);
    }
    setMonthlySales(current => ({ ...current, [key]: value }));
  };
  const updateMonthlyMargin = (key: string, value: string) => {
    if (effectiveBusinessMonths[key]) {
      commitBusinessMonth(key, editBusinessTotal(effectiveBusinessMonths[key], 'margin', value), 'margin', value); return;
    }
    resetCost(key); resetMarginBasis(key); setMonthlyMargins(current => ({ ...current, [key]: value }));
  };
  const updateMonthlyCost = (key: string, value: string) => {
    if (effectiveBusinessMonths[key]) {
      commitBusinessMonth(key, editBusinessTotal(effectiveBusinessMonths[key], 'cost', value), 'cost', value); return;
    }
    setMonthlyCosts(current => ({ ...current, [key]: value }));
  };
  const restoreVersion = (version: AnnualPlanVersion) => {
    setMonthlySales({}); setMonthlyMargins({}); setMonthlyCosts({}); setMonthlyRoyalties({});
    setSalesMarginBases({}); setBusinessMonths({}); setCollectionDrafts({}); dispatchReceipts({ type: 'reset-all' });
    setMarginOverride(null); setMissingMarginChoice('pending'); setMissingManualMargin('');
    setInvalidSheetDraft(false);
    setRestoredVersion(current => ({ version, revision: (current?.revision ?? 0) + 1 }));
  };
  const resetMonth = (key: string) => {
    const remove = (current: Record<string, string>) => { const next = { ...current }; delete next[key]; return next; };
    setMonthlySales(remove); setMonthlyMargins(remove); setMonthlyCosts(remove); setMonthlyRoyalties(remove); resetMarginBasis(key); dispatchReceipts({ type: 'reset', key });
    setBusinessMonths(current => { const next = { ...current }; delete next[key]; return next; });
    setCollectionDrafts(current => Object.fromEntries(Object.entries(current).filter(([draft]) => { const [year, month] = JSON.parse(draft); return `${year}-${month}` !== key; })));
  };

  if (onConsolidation) return null;
  if (catalogLoading) return <LoadingStatus title="Preparando filtros" detail="Consultando las opciones disponibles." />;
  if (catalogError) return <div className={styles.warning} role="alert">{catalogError}</div>;
  if (!brand || !className) return <div className={styles.emptyState}>Selecciona una marca y clase disponibles.</div>;
  if (allClasses && brandPlans.loading) return <LoadingStatus title="Preparando información" detail="Consolidando los planes guardados por clase." />;
  if (allClasses && brandPlans.error) return <div className={styles.warning} role="alert">{brandPlans.error}{' '}
    <button type="button" className={styles.targetButton} onClick={brandPlans.retry}>Reintentar consolidado</button>
    <p>No se puede calcular el consolidado sin verificar los registros guardados.</p></div>;
  if (annualPlan.readError && !annualPlan.hasLoaded) return <div className={styles.warning} role="alert">{annualPlan.readError}{' '}
    <button type="button" className={styles.targetButton} onClick={annualPlan.retry}>Reintentar lectura del plan guardado</button>
    <p>No se reemplazaron los datos guardados por un cálculo nuevo.</p></div>;
  if (annualPlan.loading) return <LoadingStatus title="Preparando información" detail={`Consultando la hoja mensual guardada de ${selectedYear}.`} />;
  if (error && !annualPlan.plan && !hasHistory) return <div className={styles.warning} role="alert">{error}</div>;
  if (!annualPlan.plan && !hasHistory && (loading || (yearsKey !== '' && loadedKey !== queryKey))) return <LoadingStatus title="Preparando información" detail="Consultando el histórico para la simulación." />;

  const accountingMarginStatus = <>
    {accountingMargin.loading && <p role="status">Cargando margen contable de Toolbox...</p>}
    {accountingMargin.error && <p role="alert">{accountingMargin.error} <button type="button" className={styles.targetButton} onClick={accountingMargin.retry}>Reintentar margen contable</button></p>}
  </>;
  const salesStatus = <>
    {annualPlan.readError && annualPlan.hasLoaded && <p role="status">No se pudo actualizar el plan guardado. Se conserva la última lectura. <button type="button" className={styles.targetButton} onClick={annualPlan.retry}>Reintentar</button></p>}
    {error && hasHistory && <p role="status">No se pudo actualizar el histórico. Se conserva la última lectura disponible.</p>}
    {sourcedReceipts.loading && <p role="status">Consultando ingresos y compras de los años planificados...</p>}
    {sourcedReceipts.error && <p role="alert">{sourcedReceipts.error}{' '}<button type="button" className={styles.targetButton} onClick={sourcedReceipts.retry}>Reintentar ingresos</button></p>}
    {sourcedSales.loading && <p role="status">Cargando ventas y costos de Toolbox...</p>}
    {sourcedSales.error && <p role="alert">{sourcedSales.error} <button type="button" className={styles.targetButton} onClick={sourcedSales.retry}>Reintentar ventas</button></p>}
    {(sales2024.loading || sales2025.loading) && <p role="status">Consultando ventas y costos históricos de 2024 y 2025 en Toolbox...</p>}
    {(sales2024.error || sales2025.error) && <p role="alert">Históricos Toolbox: {sales2024.error || sales2025.error} <button type="button" className={styles.targetButton} onClick={refreshSales}>Reintentar históricos</button></p>}
    {(previousSales.loading || olderSales.loading || annualPlan.comparisonPendingYears.length > 0) && <p role="status">Cargando los años comparados de Hoja mensual...</p>}
    {(previousSales.error || olderSales.error) && <p role="alert">Comparaciones de Hoja mensual: {previousSales.error || olderSales.error}{' '}
      <button type="button" className={styles.targetButton} onClick={refreshSales}>Reintentar comparaciones</button></p>}
    {Object.entries(annualPlan.comparisonErrors).map(([year, message]) => <p key={year} role="alert">Hoja mensual {year}: {message}{' '}
      <button type="button" className={styles.targetButton} onClick={annualPlan.retry}>Reintentar hoja comparada</button></p>)}
  </>;

  if (view === 'dashboard') return <div className={styles.panelStack}>
    {accountingMarginStatus}
    {salesStatus}
    <DashboardFlujoInventario brand={brand} className={className} commercialData={commercialData} year={selectedYear} rows={selectedMonths} scenarioMonths={simulation.months}
      unavailableYears={comparisonUnavailableYears}
      accountingMargin={effectiveAccountingMargin}
      loading={loading || accountingMargin.loading || sourcedSales.loading || sourcedReceipts.loading || sales2024.loading || sales2025.loading || previousSales.loading || olderSales.loading || annualPlan.comparisonPendingYears.length > 0}
      warnings={[error, accountingMargin.error, sourcedSales.error, sourcedReceipts.error, sales2024.error, sales2025.error, previousSales.error, olderSales.error, annualPlan.readError,
        ...Object.values(annualPlan.comparisonErrors)].filter((message): message is string => Boolean(message))}
      history={history} sourcedSales={allSourcedSales} sourcedCosts={allSourcedCosts} sourcedMargins={allSourcedMargins} budgetSource={sourcedSales.response} collectionPurchases={reportingPurchases} />
  </div>;

  return <div className={styles.panelStack}>
    {annualPlan.plan && error && <div className={styles.warning} role="status">{error} Se muestra la hoja guardada; las referencias históricas no están disponibles.</div>}

    {!readOnly && view === 'planning' && marginSource === 'toolbox' && <ToolboxMarginControls budget={nextYearBudget} choice={missingMarginChoice} manual={missingManualMargin}
      historical={context.suggestedMargin} generalOverride={marginOverride !== null} onChoice={setMissingMarginChoice}
      onManual={setMissingManualMargin} onResetGeneral={() => setMarginOverride(null)} />}





    {incompleteCount > 0 && <div className={styles.warning} role="status">{incompleteCount} meses sin cierre calculable. Completa las referencias o supuestos pendientes; no se muestran KPI anuales incompletos.</div>}


    {view === 'planning' && <>
      {accountingMarginStatus}
      {salesStatus}
      {showRoyalty(brand, className) && royalty.loading && <p role="status">Cargando royalty de Toolbox...</p>}
      {showRoyalty(brand, className) && royalty.error && <p role="alert">No se pudo cargar royalty. <button type="button" className={styles.targetButton} onClick={royalty.retry}>Reintentar</button></p>}
    </>}
    {restoredVersion && <p className={styles.warning} role="status">Versión recuperada como borrador editable. Puedes guardar una nueva versión o usar GUARDAR para actualizar el forecast principal. Los datos REAL actuales conservan prioridad.</p>}
    <PlanificacionFlujoInventario key={restoredVersion?.revision ?? 0} restoredMonths={restoredMonths ?? undefined} onRestoreVersion={!allClasses && !readOnly ? restoreVersion : undefined} onInvalidDraftChange={setInvalidSheetDraft} saveRequestRef={saveRequestRef} readOnly={readOnly} commercialData={commercialData} year={selectedYear} rows={selectedMonths} scenarioMonths={simulation.months}
      receiptCollections={effectiveReceipts} receiptCollectionReference={sourcedReceipts.response} receiptCollectionDrafts={collectionDrafts}
      onReceiptCollectionChange={updateReceiptCollection}
      receiptCollectionsLoading={sourcedReceipts.loading} receiptCollectionsError={sourcedReceipts.error}
      versionScope={{ brand, className }}
      variationReferences={allClasses ? consolidated.references : undefined}
      accountingMargin={effectiveAccountingMargin}
      royalty={royalty.response}
      comparisonSavedMonths={annualPlan.savedMonths}
      royaltyRequired={showRoyalty(brand, className)}
      savedRoyalties={savedRoyalties}
      royaltyOverrides={royaltyOverrides} royaltyDrafts={monthlyRoyalties}
      royaltyEditable={!allClasses && !sourcedSales.loading && !sourcedSales.error && Boolean(sourcedSales.response && royalty.response && accountingMargin.response)}
      onRoyaltyChange={(key, value) => setMonthlyRoyalties(current => ({ ...current, [key]: value }))}
      persistence={allClasses ? undefined : { plan: annualPlan.plan, pristine: annualPlan.pristine, dirty: annualPlan.dirty || invalidSheetDraft, saving: annualPlan.saving,
        confirmation: annualPlan.confirmation,
        onReload: annualPlan.retry,
        error: annualPlan.saveError, onSave: annualPlan.save }}
      salesSourceResponse={sourcedSales.response} salesScenario={sourcedSales.scenario}
      businessMonths={effectiveBusinessMonths} editedBusinessMonths={Object.keys(businessMonths)} onBusinessChange={updateBusiness}
      history={history} context={context} sourcedSales={allSourcedSales} sourcedCosts={allSourcedCosts} monthlySales={monthlySales} monthlyMargins={monthlyMargins} monthlyCosts={monthlyCosts} salesMarginBases={salesMarginBases}
      sourcedMargins={allSourcedMargins} sourcedReceipts={sourcedReceipts.values}
      comparisonYears={comparisonYears} onComparisonYearsChange={setComparisonYears}
      salesSource={marginSource} budget={nextYearBudget} showToolboxReference={showToolboxReference} onToolboxReferenceChange={setShowToolboxReference}
      showToolboxMarginReference={showToolboxMarginReference} onToolboxMarginReferenceChange={setShowToolboxMarginReference}
      receipts={receipts}
      onSalesChange={updateMonthlySales}
      onMarginChange={updateMonthlyMargin}
      onCostChange={updateMonthlyCost}
      onResetCost={resetCost}
      onResetMargin={(key) => { resetMarginBasis(key); setMonthlyMargins((current) => { const next = { ...current }; delete next[key]; return next; }); }}
      onReceiptChange={updateReceipt} onResetMonth={resetMonth} />
  </div>;
}
