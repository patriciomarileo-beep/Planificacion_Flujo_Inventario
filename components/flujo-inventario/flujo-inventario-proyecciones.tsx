'use client';

import { useEffect, useMemo, useReducer, useState } from 'react';
import { provisionalSalesBase, toolboxMarginBase } from '@/lib/inventory-budget';
import type { MissingMarginChoice, SalesSource } from '@/lib/inventory-budget';
import type { SalesMarginBases } from '@/lib/flujo-inventario-sales';
import { ALL_CLASSES_LABEL, ALL_CLASSES_VALUE } from '@/lib/inventory-history-filter';
import { TOTAL_BRAND_VALUE } from '@/lib/inventory-brand-plan';
import { monthlySheetCommercialData } from './monthly-sheet-commercial-data';
import { businessPlanTotals, editBusinessDetail, editBusinessTotal } from '@/lib/inventory-business-plan';
import type { BusinessField, BusinessMonthPlans, BusinessPlanEntry } from '@/lib/inventory-business-plan';
import type { InventoryMonth } from './demo-data';
import { MONTHS, summarizePeriod } from './demo-data';
import { FlowChart } from './flow-chart';
import { buildProjectionContext, simulateInventory } from './projection-model';
import { scenarioYearMonths } from './scenario-year';
import { ScenarioMonthTable } from './scenario-month-table';
import { SummaryKpis } from './summary-kpis';
import { PlanificacionFlujoInventario } from './flujo-inventario-planificacion';
import { DashboardFlujoInventario } from './flujo-inventario-dashboard';
import { ToolboxMarginControls } from './toolbox-margin-controls';
import { useInventoryBudget } from './use-inventory-budget';
import { useAnnualInventoryPlan } from './use-annual-inventory-plan';
import { useToolboxSales } from './use-toolbox-sales';
import { useAccountingMargin } from './use-accounting-margin';
import { useInventoryReceipts } from './use-inventory-receipts';
import { useCollectionPurchases } from './use-collection-purchases';
import { planningFetch } from './planning-data-cache';
import { usePlanningRevision } from './use-planning-cache';
import { createReceiptPlan, receiptPlanReducer } from './inventory-target-model';
import styles from './flujo-inventario.module.css';

interface Props {
  active: boolean;
  brand: string;
  className: string;
  historicalYears: number[];
  selectedYear: number;
  catalogLoading: boolean;
  catalogError: string | null;
  view: 'planning' | 'dashboard' | 'projection';
  onEditsChange?: (hasEdits: boolean) => void;
}

interface HistoryResponse {
  source: 'bigquery';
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

export function ProyeccionesFlujoInventario({ active, brand, className, historicalYears, selectedYear, catalogLoading, catalogError, view, onEditsChange }: Props) {
  const allClasses = className === TOTAL_BRAND_VALUE;
  const currentYear = new Date().getFullYear();
  const budgetYear = currentYear + 1;
  const [history, setHistory] = useState<InventoryMonth[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [loadedKey, setLoadedKey] = useState('');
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
  const sourcedReceipts = useInventoryReceipts(active && !catalogLoading && !catalogError, brand, className);
  const collectionPurchases = useCollectionPurchases(active && view === 'dashboard' && !catalogLoading && !catalogError, brand, className, selectedYear);
  const nextYearBudget = toolbox.budget?.year === budgetYear ? toolbox.budget : null;
  const priorPlanYears = Array.from({ length: Math.max(0, selectedYear - 2026) }, (_, index) => 2026 + index);
  const comparisonSourceYears = [...new Set([...historicalYears, ...priorPlanYears, selectedYear - 1, selectedYear - 2])]
    .filter(year => year >= 2024 && year < selectedYear);
  const sourcedSales = useToolboxSales(active && view !== 'projection' && !catalogLoading && !catalogError, brand, className, selectedYear, priorPlanYears);
  const accountingMargin = useAccountingMargin(active && view === 'planning' && !catalogLoading && !catalogError, brand, className, selectedYear);
  const sales2024 = useToolboxSales(active && view !== 'projection' && !catalogLoading && !catalogError, brand, className, 2024);
  const sales2025 = useToolboxSales(active && view !== 'projection' && !catalogLoading && !catalogError, brand, className, 2025);
  const previousSales = useToolboxSales(active && view !== 'projection' && !catalogLoading && !catalogError, brand, className, selectedYear - 1);
  const olderSales = useToolboxSales(active && view !== 'projection' && !catalogLoading && !catalogError, brand, className, selectedYear - 2);
  const allSourcedSales = { ...sales2024.values, ...sales2025.values, ...previousSales.values, ...olderSales.values, ...sourcedSales.values };
  const allSourcedCosts = { ...sales2024.costValues, ...sales2025.costValues, ...previousSales.costValues, ...olderSales.costValues, ...sourcedSales.costValues };
  const allSourcedMargins = { ...sales2024.marginValues, ...sales2025.marginValues, ...previousSales.marginValues, ...olderSales.marginValues, ...sourcedSales.marginValues };
  const refreshSales = () => { sourcedSales.retry(); sales2024.retry(); sales2025.retry(); previousSales.retry(); olderSales.retry(); };
  const receipts = receiptPlan.values;
  const draftSignature = JSON.stringify({ growth, marginOverride, manualOpening, salesBases, receipts,
    monthlySales, monthlyMargins, monthlyCosts, salesMarginBases, businessMonths, marginSource, missingMarginChoice, missingManualMargin });
  const annualPlan = useAnnualInventoryPlan(active && !allClasses && !catalogLoading && !catalogError, brand, className, selectedYear, draftSignature,
    view !== 'projection' ? comparisonSourceYears : []);
  const effectiveBusinessMonths = useMemo<BusinessMonthPlans>(() => ({
    ...Object.fromEntries(annualPlan.savedMonths.filter(month => month.businessDetails?.length)
      .map(month => [`${month.year}-${month.month}`, month.businessDetails!])), ...businessMonths,
  }), [annualPlan.savedMonths, businessMonths]);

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
      const response = await planningFetch(`/api/inventory-history?${params}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || `No se pudo consultar el año ${year}.`);
      if (body.source !== 'bigquery' || !Array.isArray(body.rows)) throw new Error('Respuesta histórica inválida.');
      return { year, body: body as HistoryResponse };
    }))
      .then((results) => {
        if (controller.signal.aborted) return;
        setHistory(results.flatMap(({ body }) => body.rows.map((row) => ({ ...row, sales: row.sales ?? 0, margin: 0, source: 'bigquery' as const }))));
        setWarnings(results.flatMap(({ year, body }) => body.warnings.map((warning) => `${year}: ${warning}`)));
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
    savedMonths: annualPlan.savedMonths,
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
  }), [growth, marginOverride, manualOpening, salesBases, receipts, monthlySales, monthlyMargins, monthlyCosts, salesMarginBases, allSourcedSales, allSourcedCosts, allSourcedMargins, sourcedReceipts.values, context, marginSource, toolbox.budget, nextYearBudget, currentYear, budgetYear, missingMarginChoice, missingManualMargin, annualPlan.savedMonths, effectiveBusinessMonths]);
  const simulation = useMemo(() => simulateInventory(context, inputs), [context, inputs]);
  const selectedMonths = scenarioYearMonths(simulation.months, history, selectedYear, allSourcedSales, allSourcedCosts, allSourcedMargins, sourcedReceipts.values)
    .map(row => allClasses ? { ...row, readOnly: true, sourceLabel: `${ALL_CLASSES_LABEL} de ${brand} · Consolidado de consulta` } : row);
  const commercialData = monthlySheetCommercialData({ year: selectedYear, rows: selectedMonths, scenarioMonths: simulation.months,
    history, sourcedSales: allSourcedSales, sourcedCosts: allSourcedCosts, sourcedMargins: allSourcedMargins, budgetSource: sourcedSales.response,
    unavailableYears: [...annualPlan.comparisonPendingYears, ...Object.keys(annualPlan.comparisonErrors).map(Number),
      ...(previousSales.loading || previousSales.error ? [selectedYear - 1] : []),
      ...(olderSales.loading || olderSales.error ? [selectedYear - 2] : [])] });
  const selectedCompleted = simulation.completed.filter((row) => row.year === selectedYear);
  const bridge = simulation.months.filter((row) => row.phase === 'bridge');
  const incompleteCount = simulation.months.filter((row) => row.closing === null).length;
  const negativeCount = simulation.completed.filter((row) => row.closing < 0).length;
  const hasEdits = [monthlySales, monthlyMargins, monthlyCosts, salesMarginBases, businessMonths, receipts, salesBases].some((values) => Object.keys(values).length > 0)
    || growth !== '0' || marginOverride !== null || manualOpening !== '' || missingMarginChoice !== 'pending' || missingManualMargin !== '';

  useEffect(() => { onEditsChange?.(hasEdits); }, [hasEdits, onEditsChange]);

  const updateSalesBase = (month: number, value: string) => setSalesBases((current) => {
    const next = { ...current };
    if (value === '') delete next[month]; else next[month] = value;
    return next;
  });
  const updateReceipt = (key: string, value: string) => dispatchReceipts({ type: 'edit', key, value });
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
  const resetMonth = (key: string) => {
    const remove = (current: Record<string, string>) => { const next = { ...current }; delete next[key]; return next; };
    setMonthlySales(remove); setMonthlyMargins(remove); setMonthlyCosts(remove); resetMarginBasis(key); dispatchReceipts({ type: 'reset', key });
    setBusinessMonths(current => { const next = { ...current }; delete next[key]; return next; });
  };

  const generalAssumptions = <section className={styles.assumptionBand} aria-labelledby="projection-assumptions-title">
      <div className={styles.sectionHeading}><div><h3 id="projection-assumptions-title">{view === 'planning' ? 'Supuestos generales' : 'Supuestos editables'}</h3><p>La venta neta de los doce meses del año planificado proviene del ANO_2 seleccionado en Toolbox, sin crecimiento adicional. Ingresos 2026–2027: CTO_ACUM_INGRESO del mes y, si falta, COMPRA de la misma marca, clase y año. Desde 2028 se mantiene el patrón histórico; sin relación automática con OTB.</p></div></div>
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
          <input type="number" min="0" max="100" step="any" aria-label={marginSource === 'toolbox' ? 'Margen general / manual, %' : 'Margen estimado, %'} aria-describedby="general-margin-description"
            placeholder="Ingresar margen" value={marginOverride ?? context.suggestedMargin ?? ''} onChange={(event) => { setMarginOverride(event.target.value); setMonthlyCosts({}); setSalesMarginBases({}); }} />
          <small id="general-margin-description">{marginSource === 'toolbox' && marginOverride === null ? `Referencia general para los demás años. En ${budgetYear} se usan márgenes mensuales Toolbox. Editar aquí aplica un supuesto manual general, salvo ediciones mensuales.` : marginOverride === null && context.suggestedMargin !== null
            ? `Sugerencia BigQuery: ${context.marginMonths} meses con venta y costo; no certificada.`
            : marginOverride === null ? 'Sin referencia suficiente; ingreso manual obligatorio.' : 'Supuesto manual editable.'}</small>
        </label>
      </div>
      {(inputs.growth === null || inputs.margin === null) && <p className={styles.scenarioMissing}>Completa crecimiento válido (-100% a 200%) y margen válido (0% a 100%).</p>}
    </section>;

  const bridgeSection = bridge.length > 0 && <section className={styles.band} aria-labelledby="projection-bridge-title">
      <div className={styles.sectionHeading}><div><h3 id="projection-bridge-title">Meses puente simulados</h3><p>Del cierre candidato a diciembre 2026. No reemplazan el histórico BigQuery.</p></div><span>{bridge.length} meses</span></div>
      <details className={styles.projectionWarnings}><summary>Ver meses puente y editar ingresos / ajustes</summary>
        <ScenarioMonthTable rows={bridge} context={context} receipts={receipts} onReceiptChange={updateReceipt} />
      </details>
    </section>;

  if (catalogLoading) return <div className={styles.emptyState} role="status">Cargando opciones reales de BigQuery...</div>;
  if (catalogError) return <div className={styles.warning} role="alert">{catalogError}</div>;
  if (!brand || !className) return <div className={styles.emptyState}>Selecciona una marca y clase disponibles.</div>;
  if (annualPlan.readError && !annualPlan.hasLoaded) return <div className={styles.warning} role="alert">{annualPlan.readError}{' '}
    <button type="button" className={styles.targetButton} onClick={annualPlan.retry}>Reintentar lectura del plan guardado</button>
    <p>No se reemplazaron los datos guardados por un cálculo nuevo.</p></div>;
  if (annualPlan.loading) return <div className={styles.emptyState} role="status">Consultando la hoja mensual guardada de {selectedYear}...</div>;
  if (error && !annualPlan.plan && !hasHistory) return <div className={styles.warning} role="alert">{error}</div>;
  if (!annualPlan.plan && !hasHistory && (loading || (yearsKey !== '' && loadedKey !== queryKey))) return <div className={styles.emptyState} role="status">Cargando histórico real para la simulación...</div>;

  const salesStatus = <>
    {annualPlan.readError && annualPlan.hasLoaded && <p role="status">No se pudo actualizar el plan guardado. Se conserva la última lectura. <button type="button" className={styles.targetButton} onClick={annualPlan.retry}>Reintentar</button></p>}
    {error && hasHistory && <p role="status">No se pudo actualizar el histórico. Se conserva la última lectura disponible.</p>}
    {sourcedReceipts.loading && <p role="status">Consultando ingresos y compras de 2026–2027...</p>}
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
    {salesStatus}
    <DashboardFlujoInventario commercialData={commercialData} year={selectedYear} rows={selectedMonths} scenarioMonths={simulation.months}
      history={history} sourcedSales={allSourcedSales} sourcedCosts={allSourcedCosts} sourcedMargins={allSourcedMargins} budgetSource={sourcedSales.response} collectionPurchases={collectionPurchases} />
  </div>;

  return <div className={styles.panelStack}>
    {allClasses && <p className={styles.planFootnote}>{ALL_CLASSES_LABEL} de {brand} · {selectedYear}. Vista consolidada de consulta basada en BigQuery. Los porcentajes y días se calculan sobre los importes consolidados. Los planes guardados y las ediciones individuales se consultan al seleccionar cada clase.</p>}
    {annualPlan.plan && <p className={styles.planFootnote}>La Hoja mensual utiliza el plan anual guardado en BigQuery para {selectedYear}, {brand} / {className}. Puedes editar sus valores y guardar los cambios.</p>}
    {annualPlan.plan && error && <div className={styles.warning} role="status">{error} Se muestra la hoja guardada; las referencias históricas no están disponibles.</div>}
    {view === 'projection' && <p className={styles.planFootnote}>Ventas base {budgetYear}: PPTO (provisorio).
        {' '}Se conservan las ventas Toolbox de los escenarios seleccionados en Planificación y el arrastre de stock.
        {(toolbox.error || !nextYearBudget) && ` La base PPTO no está disponible; los meses ${budgetYear} sin venta manual quedan pendientes.`}</p>}
    {view === 'planning' && marginSource === 'toolbox' && <ToolboxMarginControls budget={nextYearBudget} choice={missingMarginChoice} manual={missingManualMargin}
      historical={context.suggestedMargin} generalOverride={marginOverride !== null} onChoice={setMissingMarginChoice}
      onManual={setMissingManualMargin} onResetGeneral={() => setMarginOverride(null)} />}

    {view === 'projection' && <section className={styles.band} aria-labelledby="projection-base-title">
      <div className={styles.sectionHeading}><div><h3 id="projection-base-title">Origen histórico</h3><p>Fuente: BigQuery, Plan Flujo Inventario. Año calendario, no año de colección.</p></div></div>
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

    {view === 'planning' ? !allClasses && <details className={styles.advancedConfig}>
      <summary className={styles.advancedSummary}>
        <strong>Configuración avanzada de simulación</strong>
        <small>Supuestos generales, meses puente y parámetros de proyección</small>
      </summary>
      <div className={styles.advancedContent}>{generalAssumptions}{bridgeSection}</div>
    </details> : generalAssumptions}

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

    {incompleteCount > 0 && <div className={styles.warning} role="status">{incompleteCount} meses sin cierre calculable. Completa las referencias o supuestos pendientes; no se muestran KPI anuales incompletos.</div>}
    {negativeCount > 0 && <div className={styles.warning} role="status">Stock negativo en {negativeCount} meses simulados. No se aplicó corrección automática.</div>}
    {!allClasses && selectedMonths.some((row) => row.readOnly) && <p className={styles.planFootnote}>Se muestran enero a diciembre. Antes del inicio de la simulación, los saldos históricos permanecen en solo lectura; la venta neta y las salidas a costo usan Toolbox. Los datos ausentes quedan pendientes, salvo ingresos previstos sin datos, que usan 0.</p>}

    {view === 'projection' && bridgeSection}

    {view === 'planning' && <>
      {accountingMargin.loading && <p role="status">Cargando margen contable de Toolbox...</p>}
      {accountingMargin.error && <p role="alert">{accountingMargin.error} <button type="button" className={styles.targetButton} onClick={accountingMargin.retry}>Reintentar margen contable</button></p>}
      {salesStatus}
    </>}
    {view === 'planning' ? <PlanificacionFlujoInventario commercialData={commercialData} year={selectedYear} rows={selectedMonths} scenarioMonths={simulation.months}
      accountingMargin={accountingMargin.response}
      persistence={allClasses ? undefined : { plan: annualPlan.plan, pristine: annualPlan.pristine, dirty: annualPlan.dirty, saving: annualPlan.saving,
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
      onReceiptChange={updateReceipt} onResetMonth={resetMonth} /> : <>
    {(Object.keys(monthlySales).length > 0 || Object.keys(monthlyMargins).length > 0 || Object.keys(monthlyCosts).length > 0) && <p className={styles.planFootnote}>Este resultado incluye ventas, márgenes o salidas a costo mensuales editados en Planificación; prevalecen sobre los supuestos generales.</p>}
    <section className={styles.band} aria-labelledby="projection-kpi-title">
      <div className={styles.sectionHeading}><div><h3 id="projection-kpi-title">Resultado simulado {selectedYear}</h3><p>MM CLP. Cada cierre pasa a ser la apertura del siguiente mes.</p></div><span>Simulación</span></div>
      {selectedCompleted.length === 12 ? <SummaryKpis rows={selectedCompleted} />
        : <div className={styles.emptyState}>Año incompleto: {selectedCompleted.length}/12 cierres calculados. Revisa los meses pendientes.</div>}
    </section>

    {selectedCompleted.length > 0 && <>
      <section className={styles.band} aria-labelledby="projection-stock-chart-title">
        <div className={styles.sectionHeading}><div><h3 id="projection-stock-chart-title">Stock final simulado, {selectedYear}</h3><p>MM CLP. Valores del escenario, no datos oficiales.</p></div></div>
        <FlowChart rows={selectedCompleted} kind="stock" interactive />
      </section>
      <section className={styles.band} aria-labelledby="projection-movement-chart-title">
        <div className={styles.sectionHeading}><div><h3 id="projection-movement-chart-title">Ingresos y salidas simulados, {selectedYear}</h3><p>Ingresos previstos frente a salidas a costo, MM CLP.</p></div></div>
        <FlowChart rows={selectedCompleted} kind="movements" interactive />
      </section>
    </>}

    <section className={styles.band} aria-labelledby="projection-years-title">
      <div className={styles.sectionHeading}><div><h3 id="projection-years-title">Horizonte 2027–2029</h3><p>Solo años con 12 cierres calculados.</p></div></div>
      <div className={styles.yearStrip}>{[2027, 2028, 2029].map((year) => {
        const yearRows = simulation.completed.filter((row) => row.year === year);
        const totals = yearRows.length === 12 ? summarizePeriod(yearRows) : null;
        return <div key={year} className={styles.yearItem}><strong>{year}</strong>{totals ? <>
          <span>Inicial {format(totals.opening)} MM</span><span>Ingresos {format(totals.receipts)} MM</span>
          <span>Salidas {format(totals.cost)} MM</span><span>Final {format(totals.closing)} MM</span>
        </> : <span>Pendiente ({yearRows.length}/12 meses)</span>}</div>;
      })}</div>
    </section>

    <section className={styles.band} aria-labelledby="projection-table-title">
      <div className={styles.sectionHeading}><div><h3 id="projection-table-title">Detalle mensual {selectedYear}</h3><p>Editar ingresos recalcula los meses posteriores hasta 2029. Ajustes previstos = stock final proyectado - stock inicial - ingresos previstos + salidas a costo.</p></div></div>
      <ScenarioMonthTable rows={selectedMonths} context={context} receipts={receipts} onReceiptChange={updateReceipt} />
    </section>
    </>}
  </div>;
}
