'use client';

import { usePlanningScenarioRuntime } from '../compartido/planning-scenario-runtime-provider';
import { usePlanningScenarioRuntimeSources } from '../compartido/use-planning-scenario-runtime';
import { createObservedPlanningCache } from '../compartido/observed-inventory-client';
import type { ObservedPlanningCache } from '../compartido/observed-inventory-client';
import type { GtcCatalog } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { useEffect, useMemo, useReducer, useState } from 'react';
import { generalReceiptAnchor, connectEstimatedReceiptAnchor } from '../compartido/intermediate-receipt-anchor';
import type { ReceiptScenarioAnchor } from '../compartido/intermediate-receipt-anchor';
import type { ReactNode } from 'react';
import { provisionalSalesBase, toolboxMarginBase } from '@/lib/menus/flujo-inventario/compartido/inventory-budget';
import type { MissingMarginChoice, SalesSource } from '@/lib/menus/flujo-inventario/compartido/inventory-budget';
import type { SalesMarginBases } from '@/lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import { businessPlanTotals, editBusinessDetail, editBusinessTotal } from '@/lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import type { BusinessField, BusinessMonthPlans, BusinessPlanEntry } from '@/lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import type { InventoryMonth } from '../compartido/demo-data';
import { MONTHS, summarizePeriod } from '../compartido/demo-data';
import { FlowChart } from '../compartido/flow-chart';
import { simulateInventory } from '../compartido/projection-model';
import { automaticFinancialContext } from '../compartido/automatic-financial-context';
import { historicalMeanReceiptProjection, withoutMeanReceiptForecast } from '../compartido/general-receipt-forecast';
import { scenarioYearMonths } from '../compartido/scenario-year';
import { ScenarioMonthTable } from '../compartido/scenario-month-table';
import { SummaryKpis } from '../compartido/summary-kpis';
import { useSegmentPlanningPresentation } from '../compartido/segment-reconstruction-2026-panel';
import { PlanificacionFlujoInventario } from '../planificacion/flujo-inventario-gtc-planificacion';
import { ToolboxMarginControls } from '../compartido/toolbox-margin-controls';
import { useInventoryBudget } from '../compartido/use-inventory-budget';
import { useHistoricalAccountingMargin } from '../compartido/use-historical-accounting-margin';
import { useToolboxSales } from '../compartido/use-toolbox-sales';
import { useSalesBusinessDetails } from '../compartido/use-sales-business-details';
import { referenceBusinessMonths } from '../compartido/aggregate-planning-reference';
import type { AggregatePlanningReference } from '../compartido/aggregate-planning-reference';
import { CollectionPendingCompletion } from '../compartido/collection-pending-completion';
import { collectionGenerationPreview } from '../compartido/collection-planning-state';
import { StockOpeningDistribution } from '../compartido/stock-opening-distribution-panel';
import { aggregateStockSource } from '../compartido/stock-opening-distribution';
import { useCollectionPlanning } from '../compartido/use-collection-planning';
import type { CommercialPhase } from '../compartido/planning-source-adapter';
import type { CollectionPlanningConnection } from '../compartido/use-collection-planning';
import { gtcLabel } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { usePlanningDataCache } from '../compartido/planning-data-cache-context';
import { PlanningFinancialSummary } from '../compartido/planning-financial-summary';
import { PlanningSheetNavigation } from '../compartido/planning-sheet-header';
import headerStyles from '../compartido/planning-sheet-header.module.css';
import { planningFinancialSummary } from '../compartido/planning-financial-summary-model';
import { generalSummaryBinding } from '../compartido/planning-financial-summary-source';
import type { SummaryHistorySource } from '../compartido/planning-financial-summary-source';
import { usePlanningRevision } from '../compartido/use-planning-cache';
import { createReceiptPlan, receiptPlanReducer } from '../compartido/inventory-target-model';
import styles from '../compartido/flujo-inventario-gtc.module.css';

interface Props {
  scenarioCatalog?: GtcCatalog|null;
  scenarioObservedCache?: ObservedPlanningCache;
  active: boolean;
  navigation?: ReactNode;
  showPlanningSheet?: boolean;
  navigationAdvanced?: ReactNode;
  brand: string;
  className: string;
  historicalYears: number[];
  selectedYear: number;
  catalogLoading: boolean;
  catalogError: string | null;
  view: 'planning' | 'projection';
  onEditsChange?: (hasEdits: boolean) => void;
  onReceiptScenarioChange?: (value:ReceiptScenarioAnchor|null)=>void;
  collection?: CollectionPlanningConnection;
}

interface HistoryResponse {
  source: 'bigquery';
  cacheVersion?: string;
  rows: Array<Omit<InventoryMonth, 'source' | 'margin'>>;
  warnings: string[];
}

const format = (value: number) => new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }).format(value);
const parse = (raw: string, min: number, max: number): number | null => {
  if (raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= min && value <= max ? value : null;
};
const numericOverrides = (raw: Record<string, string>): Record<string, number> => Object.fromEntries(
  Object.entries(raw).map(([key, value]) => [key, value.trim() === '' ? Number.NaN : Number(value)]),
);

export function ProyeccionesFlujoInventario({ active, navigation, navigationAdvanced, showPlanningSheet = true, brand, className, historicalYears, selectedYear, catalogLoading, catalogError, view, onEditsChange, onReceiptScenarioChange, collection, scenarioCatalog, scenarioObservedCache }: Props) {
  const planningDataCache=usePlanningDataCache(),planningFetch=planningDataCache.fetch;
  const scenarioRuntime=usePlanningScenarioRuntime();
  const experimental=!!scenarioRuntime?.enabled&&selectedYear===2026&&!collection;
  const ownScenarioCache=useMemo(()=>createObservedPlanningCache(),[]);
  const reconstruction = useSegmentPlanningPresentation();
  const currentYear = new Date().getFullYear();
  const budgetYear = currentYear + 1;
  const [history, setHistory] = useState<InventoryMonth[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [receiptHistoryVersion,setReceiptHistoryVersion]=useState<string|undefined>(undefined);
  const [loadedKey, setLoadedKey] = useState('');
  const [summaryHistorySource,setSummaryHistorySource]=useState<SummaryHistorySource|null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [growth, setGrowth] = useState('0');
  const [marginOverride, setMarginOverride] = useState<string | null>(null);
  const [manualOpening, setManualOpening] = useState('');
  const [salesBases, setSalesBases] = useState<Record<number, string>>({});
  const [receiptPlan, dispatchReceipts] = useReducer(receiptPlanReducer, undefined, createReceiptPlan);
  const [monthlySales, setMonthlySales] = useState<Record<string, string>>({});
  const [monthlyMargins, setMonthlyMargins] = useState<Record<string, string>>({});
  const [monthlyCosts, setMonthlyCosts] = useState<Record<string, string>>({});
  const [salesMarginBases, setSalesMarginBases] = useState<SalesMarginBases>({});
  const [businessMonths, setBusinessMonths] = useState<BusinessMonthPlans>({});
  const [comparisonYears, setComparisonYears] = useState<number[]>([]);
  const [marginSource, setMarginSource] = useState<SalesSource>('history');
  const [showToolboxReference, setShowToolboxReference] = useState(false);
  const [showToolboxMarginReference, setShowToolboxMarginReference] = useState(false);
  const [missingMarginChoice, setMissingMarginChoice] = useState<MissingMarginChoice>('pending');
  const [missingManualMargin, setMissingManualMargin] = useState('');
  const toolbox = useInventoryBudget(active && !catalogLoading && !catalogError, brand, className);
  const nextYearBudget = toolbox.budget?.year === budgetYear ? toolbox.budget : null;
  const sourcedSales = useToolboxSales(active && view === 'planning' && !catalogLoading && !catalogError, brand, className, selectedYear, view==='planning'&&!collection&&!reconstruction&&selectedYear===2026);
  const referenceDetails = useSalesBusinessDetails(Boolean(collection), sourcedSales.response, sourcedSales.scenario);
  const sales2024 = useToolboxSales(active && view === 'planning' && !catalogLoading && !catalogError, brand, className, 2024);
  const sales2025 = useToolboxSales(active && view === 'planning' && !catalogLoading && !catalogError, brand, className, 2025);
  const allSourcedSales = { ...sales2024.values, ...sales2025.values, ...sourcedSales.values };
  const allSourcedCosts = { ...sales2024.costValues, ...sales2025.costValues, ...sourcedSales.costValues };
  const allSourcedMargins = { ...sales2024.marginValues, ...sales2025.marginValues, ...sourcedSales.marginValues };
  const refreshSales = () => { sourcedSales.retry(); sales2024.retry(); sales2025.retry(); };
  const receipts = receiptPlan.values;
  // Automatic V2 never loads or merges annual saved plans (including business details).
  const effectiveBusinessMonths = businessMonths;
  const showHistoricalRatios = active && view === 'planning' && (showPlanningSheet||experimental) && !collection && !reconstruction && selectedYear === 2026;
  const historicalAccounting = useHistoricalAccountingMargin(showHistoricalRatios, brand, className, selectedYear);
  const hybridRoyalty = useHistoricalAccountingMargin(showHistoricalRatios && planningDataCache.identity.model==='hybrid', brand, className, selectedYear, 'royalty');

  const yearsKey = historicalYears.join(',');
  const historyRevision = usePlanningRevision('history');
  const queryKey = `${brand}|${className}|${yearsKey}|${historyRevision}`;
  useEffect(() => {
    if (!active || !brand || !className || yearsKey === '' || loadedKey === queryKey) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    Promise.all(yearsKey.split(',').map(async (year) => {
      const params = new URLSearchParams({ marca: brand, clase: className, anio: year });
      const response = await planningFetch(`/api/inventory-history?${params}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || `No se pudo consultar el año ${year}.`);
      if (body.source !== 'bigquery' || !Array.isArray(body.rows)) throw new Error('Respuesta histórica inválida.');
      return { year, body: body as HistoryResponse };
    }))
      .then((results) => {
        if (controller.signal.aborted) return;
        const historyVersions=results.flatMap(({body})=>{try{const value=body.cacheVersion?JSON.parse(body.cacheVersion).history:undefined;
          return typeof value==='string'?[value]:[];}catch{return [];}});
        setReceiptHistoryVersion(historyVersions.length===results.length&&new Set(historyVersions).size===1?historyVersions[0]:undefined);
        setSummaryHistorySource({brand,className,requestKey:queryKey,versions:results.map(r=>r.body.cacheVersion??null)});
        setHistory(results.flatMap(({ body }) => body.rows.map((row) => ({ ...row, sales: row.sales ?? 0, margin: 0, source: 'bigquery' as const }))));
        setWarnings(results.flatMap(({ year, body }) => body.warnings.map((warning) => `${year}: ${warning}`)));
        // Finish loading before loadedKey triggers effect cleanup and aborts this controller.
        setLoading(false);
        setLoadedKey(queryKey);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'No se pudo leer el histórico.');
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [active, brand, className, yearsKey, loadedKey, queryKey,planningFetch]);

  const receiptStamps=history.map(r=>r.daysEvidence?.table==='forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO'?Number(r.daysEvidence.version):Number.NaN);
  const receiptSourceModifiedAt=receiptStamps.length&&receiptStamps.every(v=>Number.isFinite(v)&&v>0&&Number.isFinite(new Date(v).getTime()))&&new Set(receiptStamps).size===1
    ?new Date(receiptStamps[0]).toISOString():undefined;
  // Parent scope stays mounted while Genre/Type is visible; never estimate separately per child.
  const canEstimateReceipts = active && view === 'planning' && !collection && !reconstruction && selectedYear === 2026;
  const sharedReceiptForecast = useMemo(() => canEstimateReceipts ? historicalMeanReceiptProjection({ brand, className, year: selectedYear }, history, {
    ready: !loading && loadedKey === queryKey && !error && !catalogLoading && !catalogError, historyVersion: receiptHistoryVersion, sourceModifiedAt: receiptSourceModifiedAt,
  }) : null, [canEstimateReceipts, brand, className, selectedYear, history, loading, loadedKey, queryKey, error, catalogLoading, catalogError, receiptHistoryVersion, receiptSourceModifiedAt]);
  const generalReceiptForecast = showHistoricalRatios ? sharedReceiptForecast : null;

  const context = useMemo(() => automaticFinancialContext(history, selectedYear), [history, selectedYear]);
  const inputs = useMemo(() => ({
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
    originalSourcesOnly: true,
    ...(generalReceiptForecast ? { generalReceiptForecast } : {}),
    startAfter: selectedYear === 2026 ? { year: 2026, month: 9 } : undefined,
    businessTotals: Object.fromEntries(Object.entries(effectiveBusinessMonths).map(([key, entries]) => [key, businessPlanTotals(entries)])),
    sourcedSales: allSourcedSales,
    sourcedCosts: allSourcedCosts,
    sourcedMargins: allSourcedMargins,
    yearSalesBase: provisionalSalesBase(toolbox.budget, currentYear),
    yearMarginBase: marginSource === 'toolbox' ? { ...toolboxMarginBase(nextYearBudget, {
      choice: missingMarginChoice, historical: context.suggestedMargin, manual: parse(missingManualMargin, 0, 100),
      generalOverride: marginOverride === null ? undefined : parse(marginOverride, 0, 100),
    }), year: budgetYear } : undefined,
  }), [selectedYear, growth, marginOverride, manualOpening, salesBases, receipts, monthlySales, monthlyMargins, monthlyCosts, salesMarginBases, allSourcedSales, allSourcedCosts, allSourcedMargins, context, marginSource, toolbox.budget, nextYearBudget, currentYear, budgetYear, missingMarginChoice, missingManualMargin, effectiveBusinessMonths, generalReceiptForecast]);
  const simulation = useMemo(() => simulateInventory(context, inputs), [context, inputs]);
  const selectedMonths = scenarioYearMonths(simulation.months, history, selectedYear, allSourcedSales, allSourcedCosts, allSourcedMargins, true);
  const selectedCompleted = simulation.completed.filter((row) => row.year === selectedYear);
  const bridge = simulation.months.filter((row) => row.phase === 'bridge');
  const incompleteCount = simulation.months.filter((row) => row.closing === null && (view !== 'planning' || row.year === selectedYear)).length;
  const negativeCount = simulation.completed.filter((row) => row.closing < 0).length;
  const hasEdits = [monthlySales, monthlyMargins, monthlyCosts, salesMarginBases, businessMonths, receipts, salesBases].some((values) => Object.keys(values).length > 0)
    || growth !== '0' || marginOverride !== null || manualOpening !== '' || missingMarginChoice !== 'pending' || missingManualMargin !== '';

  useEffect(() => { onEditsChange?.(hasEdits); }, [hasEdits, onEditsChange]);


  // Keep legacy row-based sources isolated; publish authorized M2 through its explicit contract.
  const receiptAnchorRows = withoutMeanReceiptForecast(selectedMonths);
  const aggregateReference: AggregatePlanningReference = { brand, className, year: selectedYear,
    ready: !catalogLoading && !catalogError
      // Proposals need the financial sales/business source, not the aggregate historical stock.
      && Boolean(sourcedSales.response)
      && !sourcedSales.loading && !sourcedSales.error && !referenceDetails.loading && !referenceDetails.error,
    error: sourcedSales.error ?? referenceDetails.error ?? catalogError,
    receiptsReady: !loading && loadedKey===queryKey && !error,
    receiptHistoryVersion,receiptSourceModifiedAt,
    receiptReferences: context.receiptReferences,
    receiptScenarioId: JSON.stringify([brand,className,selectedYear,historyRevision,
      receipts,receiptAnchorRows.map(r=>[r.month,r.receipts,r.receiptsOrigin])]),
    rows: selectedMonths,
    businesses: referenceBusinessMonths(selectedMonths, effectiveBusinessMonths, referenceDetails.rows, referenceDetails.costs, {
      persisted: false, sales: monthlySales, margins: monthlyMargins, costs: monthlyCosts, marginBases: salesMarginBases,
    }),
    origin: 'Referencia agregada de Toolbox ' + sourcedSales.scenario,
    sourceVersion: sourcedSales.response?.cacheVersion ?? null, scenario: sourcedSales.scenario, hasLocalEdits: hasEdits };
  const receiptAnchor=active&&view==='planning'&&!collection&&!reconstruction&&selectedYear===2026
    ?connectEstimatedReceiptAnchor(generalReceiptAnchor({...aggregateReference, rows: receiptAnchorRows},!catalogLoading&&!catalogError,receipts,undefined,history), sharedReceiptForecast):null;
  const receiptAnchorId=receiptAnchor?.id??'';
  useEffect(()=>{onReceiptScenarioChange?.(receiptAnchor);},[receiptAnchorId,onReceiptScenarioChange]);
  usePlanningScenarioRuntimeSources({
    context:{brand,className,year:selectedYear},catalog:scenarioCatalog??null,cache:scenarioObservedCache??ownScenarioCache,
    ready:active&&!loading&&loadedKey===queryKey&&!catalogLoading&&!sourcedSales.loading&&!toolbox.loading
      &&!!historicalAccounting.response&&!sales2025.loading,
    error:error||catalogError||sourcedSales.error||toolbox.error||historicalAccounting.error||sales2025.error,
    history,historyVersion:receiptHistoryVersion,sourceModifiedAt:receiptSourceModifiedAt,generalMonths:selectedMonths,
    anchor:receiptAnchor,sourceRevision:historyRevision,royalty:hybridRoyalty.response,royaltyError:hybridRoyalty.error,budget:toolbox.budget,accounting:historicalAccounting.response,reference:sales2025.response,
  });
  const effectiveOpening = selectedMonths.find(month => month.month === 1)?.opening;
  const stockSource = collection && aggregateReference.ready && !loading && !error
    && effectiveOpening !== null && effectiveOpening !== undefined ? aggregateStockSource({
      brand, className, year: selectedYear, value: effectiveOpening,
      nature: context.base ? 'proyección financiera con meses puente' : 'supuesto manual agregado',
      planId: null, planVersion: null,
      referenceDate: (selectedYear - 1) + '-12 → ' + selectedYear + '-01',
      origin: context.base ? 'Motor V2 desde histórico ' + context.base.month + '/' + context.base.year : 'Entrada manual agregada',
      version: JSON.stringify([historyRevision, sourcedSales.response?.cacheVersion, sourcedSales.scenario]),
    }) : null;
  const collectionPlan = useCollectionPlanning(collection, aggregateReference, stockSource);
  const collectionKey = collectionPlan.prepared?.key ?? '';
  const collectionBridge = collectionPlan.bridge;
  const shownSimulation = useMemo(() => collectionBridge
    ? simulateInventory(collectionBridge.context, collectionBridge.inputs) : simulation, [collectionBridge, simulation]);
  const shownMonths = collectionBridge ? scenarioYearMonths(shownSimulation.months, [], selectedYear).map(row => ({
    ...row, sourceLabel: 'Escenario local por Colección; apertura explícita y continuidad del cierre anterior.',
    salesOrigin: 'Escenario comercial de Colección; suma de estimaciones automáticas y decisiones adoptadas o manuales.',
    marginOrigin: 'Margen derivado de ventas y costos de los negocios de la Colección.',
    costOrigin: 'Costo de los negocios calculado o editado mediante las reglas originales.',
    receiptsOrigin: collectionPlan.receiptOrigin(row.year + '-' + row.month),
  })) : selectedMonths;
  const shownIncomplete = collectionBridge ? shownMonths.filter(row => row.closing === null).length : incompleteCount;
  const shownNegative = collectionBridge ? shownMonths.filter(row => row.closing !== null && row.closing < 0).length : negativeCount;
  const collectionNames = collectionPlan.prepared?.months[0].businesses.map(row => row.name) ?? [];
  const monthNames = (months: readonly number[]) => months.map(month => MONTHS[month - 1]).join(', ') || 'ninguno';

  const collectionEdit = (type: 'business' | 'total', key: string, name: string | null, field: BusinessField, raw: string) => {
    if (collection) collection.dispatch({ type, scope: collection.scope, period: key, name, field, raw, names: collectionNames, baseline: collectionBridge?.businessMonths[key] });
  };

  const updateSalesBase = (month: number, value: string) => setSalesBases((current) => {
    const next = { ...current };
    if (value === '') delete next[month]; else next[month] = value;
    return next;
  });
  const updateReceipt = (key: string, value: string) => {
    if (collection) { collection.dispatch({ type: 'receipt', scope: collection.scope, period: key, raw: value }); return; }
    dispatchReceipts({ type: 'edit', key, value });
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
    if (collection) { collectionEdit('business', key, name, field, raw); return; }
    commitBusinessMonth(key, editBusinessDetail(entries, name, field, raw));
  };
  const updateMonthlySales = (key: string, value: string) => {
    if (collection) { collectionEdit('total', key, null, 'sales', value); return; }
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
    if (collection) { collectionEdit('total', key, null, 'margin', value); return; }
    if (effectiveBusinessMonths[key]) {
      commitBusinessMonth(key, editBusinessTotal(effectiveBusinessMonths[key], 'margin', value), 'margin', value); return;
    }
    resetCost(key); resetMarginBasis(key); setMonthlyMargins(current => ({ ...current, [key]: value }));
  };
  const updateMonthlyCost = (key: string, value: string) => {
    if (collection) { collectionEdit('total', key, null, 'cost', value); return; }
    if (effectiveBusinessMonths[key]) {
      commitBusinessMonth(key, editBusinessTotal(effectiveBusinessMonths[key], 'cost', value), 'cost', value); return;
    }
    setMonthlyCosts(current => ({ ...current, [key]: value }));
  };
  const resetMonth = (key: string) => {
    if (collection) { collection.dispatch({ type: 'reset-month', scope: collection.scope, period: key }); return; }
    const remove = (current: Record<string, string>) => { const next = { ...current }; delete next[key]; return next; };
    setMonthlySales(remove); setMonthlyMargins(remove); setMonthlyCosts(remove); resetMarginBasis(key); dispatchReceipts({ type: 'reset', key });
    setBusinessMonths(current => { const next = { ...current }; delete next[key]; return next; });
  };

  const generalAssumptions = <section className={styles.assumptionBand} aria-labelledby="gtc-projection-assumptions-title">
      <div className={styles.sectionHeading}><div><h3 id="gtc-projection-assumptions-title">{view === 'planning' ? 'Supuestos generales' : 'Supuestos editables'}</h3><p>La venta neta de los doce meses del año planificado proviene del ANO_2 seleccionado en Toolbox, sin crecimiento adicional. Ingresos: patrón nominal de CTO_ACUM_INGRESO, pendiente de validación; sin relación automática con OTB.</p></div></div>
      <div className={styles.assumptionGrid}>
        {view === 'planning' && !context.base && <label className={styles.assumptionField}>Stock final hipotético de diciembre 2026, MM CLP
          <input type="number" min="0" step="any" value={manualOpening} onChange={event => setManualOpening(event.target.value)} placeholder="Ingreso manual obligatorio" />
          <small>Este importe inicia una simulación en enero 2027.</small>
        </label>}
        {view === 'planning' && <label className={styles.assumptionField}>Base de margen {budgetYear}
          <select value={marginSource} aria-label={`Base de margen ${budgetYear}`} onChange={event => setMarginSource(event.target.value as SalesSource)}>
            <option value="history">Margen histórico estimado</option>
            <option value="toolbox" disabled={!nextYearBudget || nextYearBudget.availability === 'missing'}>Margen comercial PPTO (provisorio)</option>
          </select>
        </label>}
        <label className={styles.assumptionField}>Crecimiento anual de ventas, %
          <input type="number" min="-100" max="200" step="any" value={growth} onChange={(event) => setGrowth(event.target.value)} />
          <small>Hipótesis inicial: 0%. Editable; no es regla oficial.</small>
        </label>
        <label className={styles.assumptionField}>{marginSource === 'toolbox' ? 'Margen general / manual, %' : 'Margen estimado, %'}
          <input type="number" min="0" max="100" step="any" aria-label={marginSource === 'toolbox' ? 'Margen general / manual, %' : 'Margen estimado, %'} aria-describedby="gtc-general-margin-description"
            placeholder="Ingresar margen" value={marginOverride ?? context.suggestedMargin ?? ''} onChange={(event) => { setMarginOverride(event.target.value); setMonthlyCosts({}); setSalesMarginBases({}); }} />
          <small id="gtc-general-margin-description">{marginSource === 'toolbox' && marginOverride === null ? `Referencia general para los demás años. En ${budgetYear} se usan márgenes mensuales Toolbox. Editar aquí aplica un supuesto manual general, salvo ediciones mensuales.` : marginOverride === null && context.suggestedMargin !== null
            ? `Sugerencia BigQuery: ${context.marginMonths} meses con venta y costo; no certificada.`
            : marginOverride === null ? 'Sin referencia suficiente; ingreso manual obligatorio.' : 'Supuesto manual editable.'}</small>
        </label>
      </div>
      {(inputs.growth === null || inputs.margin === null) && <p className={styles.scenarioMissing}>Completa crecimiento válido (-100% a 200%) y margen válido (0% a 100%).</p>}
    </section>;

  const bridgeSection = bridge.length > 0 && <section className={styles.band} aria-labelledby="gtc-projection-bridge-title">
      <div className={styles.sectionHeading}><div><h3 id="gtc-projection-bridge-title">Meses puente simulados</h3><p>Del cierre candidato a diciembre 2026. No reemplazan el histórico BigQuery.</p></div><span>{bridge.length} meses</span></div>
      <details className={styles.projectionWarnings}><summary>Ver meses puente y editar ingresos / ajustes</summary>
        <ScenarioMonthTable rows={bridge} context={context} receipts={receipts} onReceiptChange={updateReceipt} />
      </details>
    </section>;

  const summaryBinding=view==='planning'&&showPlanningSheet&&!collection&&!reconstruction&&selectedYear===2026
    ?generalSummaryBinding({selected:{brand,className,year:selectedYear},history:summaryHistorySource,requestKey:queryKey,
      historyLoading:loading||(yearsKey!==''&&loadedKey!==queryKey),historyError:error,
      commercial:sourcedSales.response,commercialLoading:sourcedSales.loading,commercialError:sourcedSales.error,
      accounting:historicalAccounting.response,accountingError:historicalAccounting.error,isCurrent:planningDataCache.isCurrent}):undefined;
  const pendingAnnualSummary=summaryBinding&&summaryBinding.state!=='ready'
    ?<><PlanningSheetNavigation>{navigation}</PlanningSheetNavigation><PlanningFinancialSummary summary={planningFinancialSummary({context:summaryBinding.context,expectedRevision:summaryBinding.expectedRevision,state:summaryBinding.state,error:summaryBinding.error,source:null})}/></>:null;
  if (catalogLoading) return <div className={styles.emptyState} role="status">Cargando opciones reales de BigQuery...</div>;
  if (catalogError) return <div className={styles.warning} role="alert">{catalogError}</div>;
  if (!brand || !className) return <div className={styles.emptyState}>Selecciona una marca y clase disponibles.</div>;
  if (!reconstruction && !collection && error) return summaryBinding ? <div className={styles.panelStack}>{pendingAnnualSummary}<div className={styles.warning} role="alert">{error}</div></div> : <div className={styles.warning} role="alert">{error}</div>;
  // Retain all existing hooks and financial drafts without mounting a second, hidden grid.
  if (view === 'planning' && !showPlanningSheet) return null;
  if (!reconstruction && !collection && (loading || (yearsKey !== '' && loadedKey !== queryKey))) return summaryBinding ? <div className={styles.panelStack}>{pendingAnnualSummary}<div className={styles.emptyState} role="status">Cargando histórico real para la simulación...</div></div> : <div className={styles.emptyState} role="status">Cargando histórico real para la simulación...</div>;

  const missingCollectionInputs = collection ? [
    collectionPlan.prepared?.opening.value === null ? 'stock inicial' : '',
    shownMonths.some(row => row.sales === null) ? 'ventas por negocio' : '',
    shownMonths.some(row => row.cost === null) ? 'márgenes o costos por negocio' : '',
    shownMonths.some(row => row.receipts === null) ? 'ingresos previstos' : '',
    collectionPlan.prepared?.months.some(month => month.adjustments.value === null) ? 'hipótesis de ajustes' : '',
  ].filter(Boolean) : [];
  const generation = collectionPlan.prepared ? collectionGenerationPreview(collectionPlan.prepared,collectionPlan.draft) : null;
  const generationLoading = Boolean(collectionPlan.commercialMode==='signed' && collectionPlan.commercialDistribution?.points.some(point=>point.status==='discrepant')) || collectionPlan.commercialComposition.loading || collectionPlan.previousComposition.loading
    || Boolean(collectionPlan.commercialDistribution && (collectionPlan.commercialComposition.error || collectionPlan.previousComposition.error))
    || collectionPlan.allocation.loading || collectionPlan.otherAllocation.loading || collectionPlan.receiptRead.loading || referenceDetails.loading || collectionPlan.receiptComposition.loading
    || Boolean(collectionPlan.receiptDistribution && (collectionPlan.receiptComposition.error || !aggregateReference.receiptsReady));
  const collectionIntro = collection && (<>
      <strong>Planificación por Colección — {collectionPlan.label}</strong>
      <span>Escenario local · No guardado en BigQuery. Los ingresos usan el reparto V1 o la alternativa experimental seleccionada; ventas y costos usan el reparto conjunto de V1 o la alternativa experimental seleccionada. La apertura conserva su metodología.</span>
      {collectionPlan.receiptDistribution&&collectionPlan.receiptComposition.error&&<p role="alert">
        No se pudo preparar la composición de ingresos V1: {collectionPlan.receiptComposition.error}
        {' '}<button type="button" className={styles.targetButton} onClick={collectionPlan.receiptComposition.retry}>Reintentar composición de ingresos</button>
      </p>}
      {collectionPlan.receiptDistribution?.months.some(m=>m.status==='exceeded')&&<p role="alert" aria-label="Diferencia de ingresos frente a V1">
        Las decisiones de Colección exceden el ingreso agregado en {monthNames(collectionPlan.receiptDistribution.months.filter(m=>m.status==='exceeded').map(m=>m.month))}.
        No hay conciliación en esos meses; revisa la distribución. Se conservaron tus ediciones.
      </p>}
      {collectionPlan.commercialDistribution&&(collectionPlan.commercialComposition.error||collectionPlan.previousComposition.error)&&<p role="alert">
        No se pudo preparar la composición comercial V1: {collectionPlan.commercialComposition.error||collectionPlan.previousComposition.error}
        {' '}<button type="button" className={styles.targetButton} onClick={()=>{collectionPlan.commercialComposition.retry();collectionPlan.previousComposition.retry();}}>Reintentar composición comercial</button>
      </p>}
      {collectionPlan.commercialDistribution?.points.some(p=>p.status==='discrepant')&&<p role="alert" aria-label="Diferencia comercial frente a V1">
        Hay ventas o costos de Colección discrepantes frente al agregado V1. Se conservan tus ediciones; revisa el detalle del reparto.
      </p>}
      {collectionPlan.commercialDistribution && <label>Distribución comercial: <select aria-label="Distribución comercial" value={collectionPlan.commercialMode}
        onChange={event=>collection.dispatch({type:'commercial-distribution-mode',scope:collection.scope,mode:event.target.value as 'conservative'|'signed'})}>
        <option value="conservative">Conservadora</option>
        <option value="signed">Experimental con movimientos negativos</option>
      </select></label>}
      {collectionPlan.commercialDistribution?.mode==='signed' && <p role="status">
        Modo experimental: incluye movimientos comerciales negativos históricos. Las participaciones requieren validación del negocio.
        {' '}Las ediciones comerciales se conservan separadas por modalidad; apertura, ingresos y ajustes se mantienen.
        {' '}Los negocios con importes negativos derivados se muestran sin edición manual; no se admiten ventas ni costos manuales negativos.
      </p>}
</>);
  const collectionReferences = collection && (<>      <details className={styles.projectionReferences} aria-label="Referencias comerciales y financieras">
        <summary>Referencias comerciales y financieras</summary>
      <div aria-label="Proyección comercial automática" aria-live="polite">
        <p><strong>{collectionPlan.prepared?.commercial?.lifecycle}</strong>.
          {' '}{collectionPlan.automaticCount} ventas mensuales por negocio estimadas automáticamente, editables.
          {' '}Modelo local {collectionPlan.prepared?.commercial?.version}; no es presupuesto aprobado.</p>
        <p>Referencia principal: {collectionPlan.reference ? gtcLabel(collectionPlan.reference.collection) : 'no disponible'}
          {' '}· Movimiento {collectionPlan.reference?.year ?? 'pendiente'}.
          {' '}La edad de la Colección se conserva al trasladar la referencia.</p>
        {(collectionPlan.allocation.loading || collectionPlan.otherAllocation.loading) && <p>Calculando con las referencias comerciales disponibles…</p>}
        {(collectionPlan.allocation.error || collectionPlan.otherAllocation.error) && <p role="alert">
          {collectionPlan.allocation.error || collectionPlan.otherAllocation.error}
          {' '}<button type="button" className={styles.targetButton} onClick={() => {
            collectionPlan.allocation.retry(); if (collectionPlan.otherAllocation.error) collectionPlan.otherAllocation.retry();
          }}>Reintentar proyección comercial</button>
        </p>}
        <p>Sin estimación completa: {collectionPlan.unestimable.map(row => MONTHS[row.month - 1] + ': '
          + row.businesses.map(name => name ?? 'Sin negocio informado').join(', ')).join(' · ') || 'ningún negocio pendiente'}.</p>
        <p>En el modo V1, ventas y costos se reparten conjuntamente por negocio y mes. La parte sin correspondencia permanece en residual.
          Los costos efectivos conservan su importe de Toolbox, plan o edición. Compartir ponderaciones es una hipótesis de margen, no margen observado.</p>
        <label>Método comercial <select aria-label="Método comercial" value={collectionPlan.draft.commercialMethod??'v1'}
          onChange={e=>collection.dispatch({type:'commercial-method',scope:collection.scope,method:e.target.value as 'v1'|'collection-life-v1'})}>
          <option value="v1">Distribución de ventas y costos efectivos de V1</option>
          <option value="collection-life-v1">collection-life-v1 — experimental independiente</option>
        </select></label>
        {collectionPlan.commercialDistribution&&<details aria-label="Distribución comercial V1">
          <summary>Ver distribución mensual de ventas y costos V1</summary>
          <p>MM CLP · tolerancia 1 CLP. La conciliación numérica no certifica las ponderaciones históricas.</p>
          <ul>{collectionPlan.commercialDistribution.points.map(point=><li key={JSON.stringify([point.month,point.name])}>
            {collectionPlan.commercialMode==='signed' && <>Conciliación: {point.status==='discrepant'?'discrepante':'conserva V1 con residual'}.
              {' '}Movimientos negativos: {point.hasNegativeMovements?'sí':'no'}. Participaciones: {point.shareTotal===null?'sin referencia':new Intl.NumberFormat('es-CL',{maximumFractionDigits:6}).format(point.shareTotal*100)+'%'}.
              {' '}Participación superior al 100%: {point.allocations.some(item=>item.share!==null&&item.share>1)?'sí':'no'}. </>}
            {MONTHS[point.month-1]} · {point.name??'Sin negocio'}: V1 venta {(point.sales===null?'pendiente':format(point.sales))}, costo {(point.cost===null?'pendiente':format(point.cost))};
            {' '}residual venta {(point.residualSales===null?'pendiente':format(point.residualSales))}, costo {(point.residualCost===null?'pendiente':format(point.residualCost))};
            {' '}diferencia venta {(point.salesDifference===null?'pendiente':format(point.salesDifference))}, costo {(point.costDifference===null?'pendiente':format(point.costDifference))}.
            {' '}Referencia {point.referenceYear??'sin evidencia'}/{point.month}. {point.status}.
            <ul>{point.allocations.map(item=><li key={item.collection}>{item.collection}: venta {(item.sales===null?'pendiente':format(item.sales))}, costo {(item.cost===null?'pendiente':format(item.cost))}
              {' '}· {item.manual?'decisión conservada':(item.share??0)*100+'%'}.</li>)}</ul>
            {point.warnings.join(' ')}
          </li>)}</ul>
        </details>}
        <p aria-label="Ingresos estimados automáticamente" aria-live="polite">
          <strong>{collectionPlan.receiptDistribution?'Ingresos distribuidos desde V1 · Editables.':'Ingresos comparables experimentales · Editables.'}</strong>
          {' '}{collectionPlan.receiptCounts.automatic} estimados · {collectionPlan.receiptCounts.adopted} adoptados
          {' '}· {collectionPlan.receiptCounts.supposed} supuestos · {collectionPlan.receiptCounts.manual} manuales · {collectionPlan.receiptCounts.missing} sin importe.
          {collectionPlan.receiptRead.loading && ' Consultando referencias financieras…'}
          {collectionPlan.receiptRead.error && <> <span role="alert">{collectionPlan.receiptRead.error}</span>
            {' '}<button type="button" className={styles.targetButton}
              onClick={collectionPlan.receiptRead.retry}>Reintentar ingresos</button></>}
        </p>
        <small>Ventas, márgenes e ingresos automáticos son estimaciones locales, no presupuesto aprobado.
          Stock inicial y ajustes conservan sus decisiones explícitas. Consulta la procedencia en cada celda.</small>
      </div>
      </details>
      {collectionPlan.openingStale && <p role="alert">La apertura de distribución quedó invalidada. Revisa el total o la referencia antes de utilizarla; no se aplica al motor.</p>}
      <details id="collection-advanced-preparation" className={styles.projectionReferences} aria-label="Preparación avanzada">
        <summary>Preparación avanzada</summary>
        <p>Al generar se conserva tu apertura válida y las estimaciones existentes. Solo los huecos sin decisión previa se modelan
          sin actividad comercial, sin recepción adicional y sin ajustes extraordinarios futuros. Son supuestos editables, no datos confirmados.</p>
        {generation && <p>Se completarán {generation.sales.cells.length} ventas por negocio,
          {' '}{generation.receipts.cells.length} ingresos y {generation.adjustments.length} ajustes pendientes; se conservan los valores existentes.</p>}
        <button type="button" className={styles.targetButton} disabled={!generation?.valid || generationLoading}
          onClick={()=>{if(collectionPlan.prepared&&generation)collection.dispatch({type:'generate-annual',scope:collection.scope,
            prepared:collectionPlan.prepared,reviewedToken:generation.token});}}>Completar solo supuestos con la apertura existente</button>
        {!generation?.valid&&<p>Falta definir o aceptar una apertura válida y disponer de los negocios financieros del escenario.</p>}
        {collectionPlan.draft.generated&&<p>
          <button type="button" className={styles.targetButton} onClick={()=>collection.dispatch({type:'undo-generation',scope:collection.scope})}>
            Deshacer simulación generada</button>
          {' '}Retira solo los supuestos; conserva la apertura y las ediciones posteriores.
        </p>}
        <p aria-label="Estado de simulación anual" aria-live="polite">
          Ventas: {shownMonths.filter(row => row.sales !== null).length}/12 meses completos.
          {' '}Ingresos: {shownMonths.filter(row => row.receipts !== null).length}/12 meses completos.
          {' '}Cierres calculados: {shownMonths.filter(row => row.closing !== null).length}/12.
          {' '}Apertura: {collectionPlan.prepared?.opening.value === null ? 'pendiente' : collectionPlan.prepared?.opening.status === 'adoptado' ? 'estimación aceptada' : 'supuesto manual definido'}.
          {' '}Ajustes definidos: {collectionPlan.prepared?.months.filter(row=>row.adjustments.value!==null).length ?? 0}/12; se conserva la procedencia.
        </p>
        <p>Ventas por resolver: {monthNames(shownMonths.filter(row => row.sales === null).map(row => row.month))}.
          {' '}Ingresos por resolver: {monthNames(shownMonths.filter(row => row.receipts === null).map(row => row.month))}.
          {' '}Cierres disponibles: {monthNames(shownMonths.filter(row => row.closing !== null).map(row => row.month))}.
          {' '}Bloqueados por continuidad: {monthNames(shownMonths.filter(row => row.month > 1 && row.opening === null).map(row => row.month))}.
        </p>
      <div className={styles.assumptionGrid}>
        <label className={styles.assumptionField}>Stock inicial planificado — Enero {selectedYear} · MM CLP
          <input type="number" min="0" step="any" inputMode="decimal" aria-label={'Stock inicial planificado enero ' + selectedYear}
            placeholder="Pendiente de definir" value={collectionPlan.openingStale ? '' : collectionPlan.draft.opening}
            onChange={event => collection.dispatch({ type: 'opening', scope: collection.scope, raw: event.target.value })} />
          <small title={collectionPlan.prepared?.opening.origin}>{collectionPlan.draft.openingBase && !collectionPlan.draft.openingManual ? 'Apertura estimada aceptada; no es stock observado.' : 'Supuesto manual de apertura. Vacío significa pendiente; cero requiere entrada explícita.'}</small>
        </label>
        <label className={styles.assumptionField}><span>Hipótesis de ajustes</span>
          <span><input type="checkbox" checked={collectionPlan.draft.zeroAdjustments}
            onChange={event => collection.dispatch({ type: 'zero-adjustments', scope: collection.scope, enabled: event.target.checked })} />
            Planificar sin ajustes futuros</span>
          <small>Supuesto explícito del escenario; conserva las fórmulas originales.</small>
        </label>
      </div>
      {collectionPlan.prepared && <CollectionPendingCompletion key={collectionKey} prepared={collectionPlan.prepared}
        draft={collectionPlan.draft} dispatch={collection.dispatch} />}
        <small>La hoja recalcula al editar. Completa solo los supuestos pendientes; los importes automáticos, adoptados y manuales existentes se conservan.</small>
      </details>
      {collectionPlan.draft.commercialMethod==='collection-life-v1'&&<details className={styles.projectionReferences}>
        <summary>Revisar metodología y parámetros para meses sin respaldo</summary>
        <p>Prioridad: participación mensual de igual edad; después patrón ponderado de la misma etapa comercial.
          Máximo dos referencias por selección, con caché. Los períodos advertidos no aportan observaciones.
          Un porcentaje opcional se aplica solo donde no existe estimación respaldada; no altera observaciones ni decisiones previas.</p>
        <div className={styles.assumptionGrid}>
          {(['anticipada', 'principal', 'residual'] as CommercialPhase[]).map(phase => <label key={phase} className={styles.assumptionField}>
            Participación de escenario {phase} (% del negocio agregado)
            <input type="number" min="0" max="100" step="any" inputMode="decimal"
              aria-label={'Participación de escenario ' + phase} placeholder="Sin supuesto"
              value={collectionPlan.draft.commercialPhaseShares?.[phase] ?? ''}
              onChange={event => collection.dispatch({ type: 'commercial-phase-share', scope: collection.scope, phase, raw: event.target.value })} />
          </label>)}
        </div>
        <p>Sin valor predeterminado. El porcentaje es una hipótesis del escenario para esta Colección, no una regla oficial ni una normalización entre colecciones.</p>
        <details><summary>Ver asignación y resto por negocio y mes</summary>
          <ul>{collectionPlan.prepared?.commercial?.controls.map(row => <li key={JSON.stringify([row.month, row.name])}>
            {MONTHS[row.month - 1]} · {row.name ?? 'Sin negocio informado'}: agregado {row.aggregate === null ? 'pendiente' : format(row.aggregate)}
            {' '}MM; asignado {row.assigned === null ? 'no estimable' : format(row.assigned)}; sin asignar {row.unassigned === null ? 'no calculable' : format(row.unassigned)}.
          </li>)}</ul>
        </details>
      </details>}

      <details className={styles.projectionReferences}>
        <summary>Revisar referencias y cobertura de la base</summary>
        <label>Referencia comercial <select aria-label="Referencia comercial de la base"
          value={JSON.stringify([collectionPlan.reference?.collection, collectionPlan.reference?.year])}
          onChange={event => {
            const [collectionValue, yearValue] = JSON.parse(event.target.value) as [string, number];
            collection.dispatch({ type: 'commercial-reference', scope: collection.scope, collection: collectionValue, year: yearValue });
          }}>
          {collectionPlan.referenceChoices.map(choice => <option key={JSON.stringify([choice.collection, choice.year])}
            value={JSON.stringify([choice.collection, choice.year])}>{gtcLabel(choice.collection)} · Movimiento {choice.year}</option>)}
        </select></label>
        <p>{collectionPlan.referenceStatus}</p>
        <ul>{collectionPlan.progress.businesses.map(business => <li key={JSON.stringify(business.name)} title={business.reasons.join(' ')}>
          <strong>{business.name ?? 'Sin negocio informado'}:</strong> {business.reason}.
          {' '}Meses con propuestas: {monthNames(business.proposalMonths)}.
        </li>)}</ul>
        <p>Correspondencias verificadas en V2: BRICK &amp; MORTAR → BRICK &amp; LIFE, y nombres iguales ECOMMERCE, MARKETPLACE y WHOLESALE.
          Fuente comercial: NEGOCIO, incluidos sus CANAL. No certifica conciliación con Toolbox.</p>
        <p>Sin referencia comercial: {collectionPlan.allocation.data ? monthNames(collectionPlan.noReferenceMonths) : 'lectura pendiente'}.
          {' '}Negocios pendientes por mes: {collectionPlan.progress.periods.filter(period => period.missingBusinesses.length > 0)
            .map(period => MONTHS[period.month - 1] + ': ' + period.missingBusinesses.map(name => name ?? 'Sin negocio informado').join(', ')).join(' · ') || 'ninguno'}.</p>
        <label>Método de ingresos <select aria-label="Método de ingresos"
          value={collectionPlan.draft.receiptMethod??'v1'} onChange={e=>collection.dispatch({type:'receipt-method',scope:collection.scope,method:e.target.value as 'v1'|'comparable'})}>
          <option value="v1">Distribución de los ingresos efectivos de V1</option>
          <option value="comparable">Comparable experimental — independiente del agregado</option>
        </select></label>
        {collectionPlan.receiptDistribution?<details aria-label="Conciliación de ingresos V1"><summary>Ver distribución mensual de ingresos V1</summary>
          <p>Tolerancia: 1 CLP. El residual conserva importes no asignables. El mapeo mantiene familia, mes y edad de la cohorte; no confirma futuras recepciones.</p>
          <ul>{collectionPlan.receiptDistribution.months.map(m=><li key={m.month}>
            {MONTHS[m.month-1]}: V1 {m.total===null?'pendiente':format(m.total)} MM
            {' '}· Asignado {format(m.allocations.reduce((n,r)=>n+r.amount,0))} · Residual {m.residual===null?'pendiente':format(m.residual)}
            {' '}· Diferencia {m.difference===null?'pendiente':format(m.difference)} · {m.status}.
            {' '}Referencia {m.reference?m.reference.month+'/'+m.reference.year:'sin referencia elegible'}.
            {m.allocations.map(r=><span key={r.collection}> {r.collection}: {format(r.amount)} MM; {r.share===null?'decisión individual':format(r.share*100)+'%'}.</span>)}
            {m.warnings.length>0&&<span> {m.warnings.join(' ')}</span>}
          </li>)}</ul>
        </details>:<>
          <label>Colección de referencia de ingresos <select aria-label="Colección de referencia de ingresos"
            value={collectionPlan.receiptCollection??''} onChange={e=>collection.dispatch({type:'receipt-reference',scope:collection.scope,collection:e.target.value})}>
            {collectionPlan.receiptCollections.map(v=><option key={v} value={v}>{gtcLabel(v)}</option>)}
          </select></label>
          <p>Alternativa experimental: usa referencias comparables y no constituye una distribución del ingreso V1.</p>
          {Boolean(collectionPlan.prepared?.receiptContext.length)&&<p>Contexto fuera del año seleccionado, excluido de ingresos y apertura:
            {' '}{collectionPlan.prepared?.receiptContext.map(r=>r.reference?.month+'/'+r.reference?.year+' → '+r.month+'/'+r.year+': '+format(r.value!)+' MM').join(' · ')}</p>}
        </>}
      </details>
      {collectionPlan.partial && <p className={styles.planFootnote}>El total de ventas requiere todos los negocios. Las propuestas y las hipótesis no son presupuesto aprobado; se adoptan expresamente.</p>}
      {missingCollectionInputs.length > 0 && <p className={styles.warning} role="status" aria-label="Entradas pendientes de Colección">
        Faltan: {missingCollectionInputs.join(', ')}.
      </p>}
</>);
  const stockOpeningControl = collection && (<StockOpeningDistribution compact={view==='planning'} connection={collection} source={stockSource} draft={collectionPlan.draft}
        annual={collectionPlan.prepared && collectionPlan.sourceInput ? {input:collectionPlan.sourceInput,prepared:collectionPlan.prepared,loading:generationLoading,months:shownMonths,
          onManualOpening:()=>{const details=document.getElementById('collection-advanced-preparation') as HTMLDetailsElement|null;
            if(details){for(let parent=details.parentElement;parent;parent=parent.parentElement)if(parent instanceof HTMLDetailsElement)parent.open=true;details.open=true;details.querySelector<HTMLInputElement>('input[type="number"]')?.focus();}}} : undefined} />);
  const collectionControls = collection && <div className={styles.projectionOrigin} aria-label="Planificación por Colección">
    {view==='planning' ? <>{stockOpeningControl}
      <details className={styles.projectionReferences} data-collection-planning-advanced>
        <summary>Opciones avanzadas de planificación</summary>
        {collectionIntro}{collectionReferences}{navigationAdvanced}
      </details>
    </> : <>{collectionIntro}{stockOpeningControl}{collectionReferences}</>}
  </div>;
  const advancedInputs=<>{!collection && view === 'planning' && marginSource === 'toolbox' && <ToolboxMarginControls budget={nextYearBudget} choice={missingMarginChoice} manual={missingManualMargin}
      historical={context.suggestedMargin} generalOverride={marginOverride !== null} onChoice={setMissingMarginChoice}
      onManual={setMissingManualMargin} onResetGeneral={() => setMarginOverride(null)} />}{generalAssumptions}{bridgeSection}</>;
  const planningAdvanced = !collection && (<details className={styles.advancedConfig} data-general-planning-advanced>
      <summary className={styles.advancedSummary}>
        <strong>Opciones avanzadas de planificación</strong>
        <small>Supuestos generales, meses puente y parámetros de proyección</small>
      </summary>
      <div className={styles.advancedContent}>{experimental?<fieldset disabled style={{border:0,padding:0,margin:0}}>{advancedInputs}</fieldset>:advancedInputs}{navigationAdvanced}</div>
    </details>);
  const planningSummary = <div className={styles.planningSummary}>
    <p>{collection ? [gtcLabel(collection.scope.collection),gtcLabel(collection.scope.gender),gtcLabel(collection.scope.type)].join(' · ') : brand+' · '+className}</p>
    <p>{collection ? 'Escenario local · Distribución '+(collectionPlan.commercialMode==='signed'?'experimental con movimientos negativos':'conservadora') : 'Escenario local · Datos observados y estimaciones identificadas'}</p>
    {collection && <p className={styles.planFootnote}>
      {collectionPlan.draft.annualPreparation||collectionPlan.draft.generated?'Planificación anual generada. ':'Generación anual disponible con confirmación. '}
      {missingCollectionInputs.length>0 && 'Entradas pendientes: '+missingCollectionInputs.join(', ')+'.'}
    </p>}
    {collection && (collectionPlan.receiptComposition.error||collectionPlan.commercialComposition.error||collectionPlan.previousComposition.error
      ||collectionPlan.receiptRead.error||collectionPlan.allocation.error||collectionPlan.otherAllocation.error
      ||collectionPlan.receiptDistribution?.months.some(m=>m.status==='exceeded')
      ||collectionPlan.commercialDistribution?.points.some(p=>p.status==='discrepant')
      ||collectionPlan.openingStale) &&
      <p role="alert">Hay referencias que requieren revisión. Consulta las opciones y los detalles de procedencia.</p>}
  </div>;
  const historicalScenarioExplanation=!collection && selectedMonths.some((row) => row.readOnly) && <p className={styles.planFootnote}>Se muestran enero a diciembre. Antes del inicio de la simulación, los saldos históricos permanecen en solo lectura; la venta neta y las salidas a costo usan Toolbox. Los ingresos sin evidencia permanecen pendientes. Los ajustes futuros son cero supuesto; no se recuperan planes guardados automáticamente.</p>;
  return <div className={styles.panelStack + (summaryBinding ? ' ' + headerStyles.stack : '')} data-gtc-collection-plan={collection ? true : undefined}>
    <div hidden={Boolean(reconstruction)} style={{ display: reconstruction ? 'none' : 'contents' }}>
    {view!=='planning' && collectionControls}
    {view === 'projection' && <p className={styles.planFootnote}>Ventas base {budgetYear}: PPTO (provisorio).
        {' '}Se conservan las ventas Toolbox de los escenarios seleccionados en Planificación y el arrastre de stock.
        {(toolbox.error || !nextYearBudget) && ` La base PPTO no está disponible; los meses ${budgetYear} sin venta manual quedan pendientes.`}</p>}


    {view === 'projection' && <section className={styles.band} aria-labelledby="gtc-projection-base-title">
      <div className={styles.sectionHeading}><div><h3 id="gtc-projection-base-title">Origen histórico</h3><p>Fuente: BigQuery, Plan Flujo Inventario. Año calendario, no año de colección.</p></div></div>
      {yearsKey === '' && <p className={styles.scenarioMissing}>Sin años históricos 2024–2026 para esta combinación. Todo importe deberá ingresarse como supuesto manual.</p>}
      {context.base ? <div className={styles.projectionOrigin}>
        <strong>Stock base de simulación: {format(context.base.closing)} MM CLP</strong>
        <span>Período de origen: {MONTHS[context.base.month - 1]} {context.base.year}</span>
        <span>Estado de la base: candidato pendiente de validación independiente</span>
        {context.baseWarnings.map((warning) => <small key={warning}>{warning}</small>)}
      </div> : <div className={styles.projectionOrigin}>
        <strong>Stock base: no disponible</strong><span>No se encontró un cierre positivo observado y utilizable hasta 2026.</span>
        <label className={styles.assumptionField}>Stock final hipotético de diciembre 2026, MM CLP
          <input type="number" min="0" step="any" value={manualOpening} onChange={(event) => setManualOpening(event.target.value)} placeholder="Ingreso manual obligatorio" />
        </label>
        <small>Este importe inicia una simulación en enero 2027. No es un cierre histórico.</small>
      </div>}
      {warnings.length > 0 && <details className={styles.projectionWarnings}><summary>Advertencias del histórico ({warnings.length})</summary><ul>{warnings.map((warning, index) => <li key={`${index}-${warning}`}>{warning}</li>)}</ul></details>}
    </section>}

    {!collection && view!=='planning' && generalAssumptions}

    {view === 'projection' && <details className={styles.projectionReferences} open={Object.keys(context.salesReferences).length < 12}>
      <summary>Referencia mensual de ventas ({Object.keys(context.salesReferences).length}/12 meses con señal)</summary>
      <p>VENTA_NETA agregada por mes calendario. Puede contener fallback del SQL original; cada importe es una referencia candidata. Si falta un mes, ingresa una venta base manual para {context.base?.year ?? 2026}.
        {` Estas referencias no reemplazan las ventas del ANO_2 seleccionado ni el PPTO de ${budgetYear}; siguen alimentando los demás meses.`}</p>
      <div className={styles.salesReferenceGrid}>{MONTHS.map((monthName, index) => {
        const month = index + 1;
        const reference = context.salesReferences[month];
        return <label className={styles.assumptionField} key={month}>{monthName} — venta base, MM CLP
          <input type="number" min="0" step="any" value={salesBases[month] ?? reference?.value ?? ''} placeholder="Ingresar base" onChange={(event) => updateSalesBase(month, event.target.value)} />
          <small>{salesBases[month] !== undefined ? `Supuesto manual, año base ${context.base?.year ?? 2026}` : reference ? `Referencia BigQuery ${reference.year}` : 'Sin referencia; ingreso manual requerido'}</small>
        </label>;
      })}</div>
    </details>}

    {shownIncomplete > 0 && <div className={styles.warning} role="status">{shownIncomplete} meses sin cierre calculable. Completa las referencias o supuestos pendientes; no se muestran KPI anuales incompletos.</div>}
    {shownNegative > 0 && <div className={styles.warning} role="status">Stock negativo en {shownNegative} meses simulados. No se aplicó corrección automática.</div>}
    {!summaryBinding && historicalScenarioExplanation}

    {view === 'projection' && bridgeSection}

    {!collection && view === 'planning' && <>
      {sourcedSales.loading && <p role="status">Cargando ventas y costos de Toolbox...</p>}
      {sourcedSales.error && <p role="alert">{sourcedSales.error} <button type="button" className={styles.targetButton} onClick={sourcedSales.retry}>Reintentar ventas</button></p>}
      {(sales2024.loading || sales2025.loading) && <p role="status">Consultando ventas y costos históricos de 2024 y 2025 en Toolbox...</p>}
      {(sales2024.error || sales2025.error) && <p role="alert">Históricos Toolbox: {sales2024.error || sales2025.error} <button type="button" className={styles.targetButton} onClick={refreshSales}>Reintentar históricos</button></p>}
    </>}
    </div>
    {view === 'planning' ? <><PlanificacionFlujoInventario financialSummaryBinding={summaryBinding} scenarioInformation={summaryBinding ? historicalScenarioExplanation : undefined} historicalRatioScope={showHistoricalRatios ? { brand, className, year: selectedYear } : undefined}
      historicalAccountingMargin={historicalAccounting.response} historicalAccountingError={historicalAccounting.error} hybridRoyalty={hybridRoyalty.response} hybridRoyaltyError={hybridRoyalty.error} navigation={navigation} planningTools={!reconstruction?collectionControls:undefined} planningSummary={planningSummary} year={selectedYear} rows={shownMonths} scenarioMonths={shownSimulation.months}
      salesSourceResponse={collection ? null : sourcedSales.response} salesScenario={sourcedSales.scenario}
      businessMonths={collectionBridge?.businessMonths ?? effectiveBusinessMonths} editedBusinessMonths={collection ? Object.keys(collectionPlan.draft.months).filter(key => Boolean(collectionPlan.draft.months[key].edited)) : Object.keys(businessMonths)} onBusinessChange={updateBusiness}
      history={collection ? [] : history} context={collectionBridge?.context ?? context} sourcedSales={collection ? undefined : allSourcedSales} sourcedCosts={collection ? undefined : allSourcedCosts} monthlySales={collectionBridge?.monthlySales ?? monthlySales} monthlyMargins={collectionBridge?.monthlyMargins ?? monthlyMargins} monthlyCosts={collectionBridge?.monthlyCosts ?? monthlyCosts} salesMarginBases={salesMarginBases}
      comparisonYears={comparisonYears} onComparisonYearsChange={setComparisonYears}
      salesSource={collection ? 'history' : marginSource} budget={collection ? null : nextYearBudget} showToolboxReference={!collection && showToolboxReference} onToolboxReferenceChange={setShowToolboxReference}
      showToolboxMarginReference={!collection && showToolboxMarginReference} onToolboxMarginReferenceChange={setShowToolboxMarginReference}
      receipts={collectionBridge?.rawReceipts ?? receipts}
      preparedBusinessDetails={collection ? { names: collectionNames,
        loading: referenceDetails.loading, error: referenceDetails.error, retry: referenceDetails.retry,
        origin: collectionPlan.origin, suggestion: collectionPlan.suggestion, receiptSuggestion: collectionPlan.receiptSuggestion,
        adjustmentValue: period=>collectionPlan.draft.months[period]?.adjustment,
        adjustmentOrigin: period=>collectionPlan.prepared?.months.find(row=>row.year+'-'+row.month===period)?.adjustments.origin ?? 'Pendiente de ajuste.',
        onAdjustmentChange:(period,raw)=>collection.dispatch({type:'adjustment',scope:collection.scope,period,raw}) } : undefined}
      onSalesChange={updateMonthlySales}
      onMarginChange={updateMonthlyMargin}
      onCostChange={updateMonthlyCost}
      onResetCost={resetCost}
      onResetMargin={(key) => { resetMarginBasis(key); setMonthlyMargins((current) => { const next = { ...current }; delete next[key]; return next; }); }}
      onReceiptChange={updateReceipt} onResetMonth={resetMonth} />{!reconstruction && planningAdvanced}</> : <>
    {(Object.keys(monthlySales).length > 0 || Object.keys(monthlyMargins).length > 0 || Object.keys(monthlyCosts).length > 0) && <p className={styles.planFootnote}>Este resultado incluye ventas, márgenes o salidas a costo mensuales editados en Planificación; prevalecen sobre los supuestos generales.</p>}
    <section className={styles.band} aria-labelledby="gtc-projection-kpi-title">
      <div className={styles.sectionHeading}><div><h3 id="gtc-projection-kpi-title">Resultado simulado {selectedYear}</h3><p>MM CLP. Cada cierre pasa a ser la apertura del siguiente mes.</p></div><span>Simulación</span></div>
      {selectedCompleted.length === 12 ? <SummaryKpis rows={selectedCompleted} />
        : <div className={styles.emptyState}>Año incompleto: {selectedCompleted.length}/12 cierres calculados. Revisa los meses pendientes.</div>}
    </section>

    {selectedCompleted.length > 0 && <>
      <section className={styles.band} aria-labelledby="gtc-projection-stock-chart-title">
        <div className={styles.sectionHeading}><div><h3 id="gtc-projection-stock-chart-title">Stock final simulado, {selectedYear}</h3><p>MM CLP. Valores del escenario, no datos oficiales.</p></div></div>
        <FlowChart rows={selectedCompleted} kind="stock" interactive />
      </section>
      <section className={styles.band} aria-labelledby="gtc-projection-movement-chart-title">
        <div className={styles.sectionHeading}><div><h3 id="gtc-projection-movement-chart-title">Ingresos y salidas simulados, {selectedYear}</h3><p>Ingresos previstos frente a salidas a costo, MM CLP.</p></div></div>
        <FlowChart rows={selectedCompleted} kind="movements" interactive />
      </section>
    </>}

    <section className={styles.band} aria-labelledby="gtc-projection-years-title">
      <div className={styles.sectionHeading}><div><h3 id="gtc-projection-years-title">Horizonte 2027–2029</h3><p>Solo años con 12 cierres calculados.</p></div></div>
      <div className={styles.yearStrip}>{[2027, 2028, 2029].map((year) => {
        const yearRows = simulation.completed.filter((row) => row.year === year);
        const totals = yearRows.length === 12 ? summarizePeriod(yearRows) : null;
        return <div key={year} className={styles.yearItem}><strong>{year}</strong>{totals ? <>
          <span>Inicial {format(totals.opening)} MM</span><span>Ingresos {format(totals.receipts)} MM</span>
          <span>Salidas {format(totals.cost)} MM</span><span>Final {format(totals.closing)} MM</span>
        </> : <span>Pendiente ({yearRows.length}/12 meses)</span>}</div>;
      })}</div>
    </section>

    <section className={styles.band} aria-labelledby="gtc-projection-table-title">
      <div className={styles.sectionHeading}><div><h3 id="gtc-projection-table-title">Detalle mensual {selectedYear}</h3><p>Editar ingresos recalcula los meses posteriores hasta 2029. Ajustes previstos = stock final proyectado - stock inicial - ingresos previstos + salidas a costo.</p></div></div>
      <ScenarioMonthTable rows={selectedMonths} context={context} receipts={receipts} onReceiptChange={updateReceipt} />
    </section>
    </>}
  </div>;
}
