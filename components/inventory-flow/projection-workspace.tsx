'use client';

import { useEffect, useMemo, useReducer, useState } from 'react';
import { provisionalSalesBase, toolboxMarginBase } from '@/lib/inventory-budget';
import type { MissingMarginChoice, SalesSource } from '@/lib/inventory-budget';
import type { InventoryMonth } from './demo-data';
import { MONTHS, summarizePeriod } from './demo-data';
import { FlowChart } from './flow-chart';
import { buildProjectionContext, simulateInventory } from './projection-model';
import { scenarioYearMonths } from './scenario-year';
import { ScenarioMonthTable } from './scenario-month-table';
import { SummaryKpis } from './summary-kpis';
import { PlanningSheet } from './planning-sheet';
import { InventoryTarget } from './inventory-target';
import { SalesBasePanel } from './sales-base-panel';
import { ToolboxMarginControls } from './toolbox-margin-controls';
import { useInventoryBudget } from './use-inventory-budget';
import { createReceiptPlan, receiptPlanReducer } from './inventory-target-model';
import type { ObjectiveSettings } from './inventory-target-model';
import styles from './inventory-flow.module.css';

interface Props {
  active: boolean;
  brand: string;
  className: string;
  historicalYears: number[];
  selectedYear: number;
  catalogLoading: boolean;
  catalogError: string | null;
  view: 'planning' | 'projection';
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

export function ProjectionWorkspace({ active, brand, className, historicalYears, selectedYear, catalogLoading, catalogError, view, onEditsChange }: Props) {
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
  const [objectiveSettings, setObjectiveSettings] = useState<ObjectiveSettings>({ semester: 1, days: '', draft: null });
  const [adjustments, setAdjustments] = useState<Record<string, string>>({});
  const [monthlySales, setMonthlySales] = useState<Record<string, string>>({});
  const [monthlyMargins, setMonthlyMargins] = useState<Record<string, string>>({});
  const [comparisonYears, setComparisonYears] = useState<number[]>([]);
  const [marginSource, setMarginSource] = useState<SalesSource>('history');
  const [showToolboxReference, setShowToolboxReference] = useState(false);
  const [showToolboxMarginReference, setShowToolboxMarginReference] = useState(false);
  const [missingMarginChoice, setMissingMarginChoice] = useState<MissingMarginChoice>('pending');
  const [missingManualMargin, setMissingManualMargin] = useState('');
  const toolbox = useInventoryBudget(active && !catalogLoading && !catalogError, brand, className);
  const nextYearBudget = toolbox.budget?.year === budgetYear ? toolbox.budget : null;
  const receipts = receiptPlan.values;

  const yearsKey = historicalYears.join(',');
  const queryKey = `${brand}|${className}|${yearsKey}`;
  useEffect(() => {
    if (!active || !brand || !className || yearsKey === '' || loadedKey === queryKey) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    Promise.all(yearsKey.split(',').map(async (year) => {
      const params = new URLSearchParams({ marca: brand, clase: className, anio: year });
      const response = await fetch(`/api/inventory-history?${params}`, { signal: controller.signal, cache: 'no-store' });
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
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'No se pudo leer el histórico.');
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [active, brand, className, yearsKey, loadedKey, queryKey]);

  const context = useMemo(() => buildProjectionContext(history), [history]);
  const inputs = useMemo(() => ({
    growth: parse(growth, -100, 200),
    margin: marginOverride === null ? context.suggestedMargin : parse(marginOverride, 0, 100),
    manualOpening: parse(manualOpening, 0, Number.MAX_SAFE_INTEGER),
    salesBases: Object.fromEntries(Object.entries(salesBases).map(([key, value]) => [Number(key), value.trim() === '' ? Number.NaN : Number(value)])),
    receipts: numericOverrides(receipts),
    adjustments: numericOverrides(adjustments),
    monthlySales: numericOverrides(monthlySales),
    monthlyMargins: numericOverrides(monthlyMargins),
    yearSalesBase: provisionalSalesBase(toolbox.budget, currentYear),
    yearMarginBase: marginSource === 'toolbox' ? { ...toolboxMarginBase(nextYearBudget, {
      choice: missingMarginChoice, historical: context.suggestedMargin, manual: parse(missingManualMargin, 0, 100),
      generalOverride: marginOverride === null ? undefined : parse(marginOverride, 0, 100),
    }), year: budgetYear } : undefined,
  }), [growth, marginOverride, manualOpening, salesBases, receipts, adjustments, monthlySales, monthlyMargins, context, marginSource, toolbox.budget, nextYearBudget, currentYear, budgetYear, missingMarginChoice, missingManualMargin]);
  const simulation = useMemo(() => simulateInventory(context, inputs), [context, inputs]);
  const selectedMonths = scenarioYearMonths(simulation.months, history, selectedYear);
  const selectedCompleted = simulation.completed.filter((row) => row.year === selectedYear);
  const bridge = simulation.months.filter((row) => row.phase === 'bridge');
  const incompleteCount = simulation.months.filter((row) => row.closing === null).length;
  const negativeCount = simulation.completed.filter((row) => row.closing < 0).length;
  const hasEdits = [monthlySales, monthlyMargins, receipts, adjustments, salesBases].some((values) => Object.keys(values).length > 0)
    || growth !== '0' || marginOverride !== null || manualOpening !== '' || missingMarginChoice !== 'pending' || missingManualMargin !== '';

  useEffect(() => { onEditsChange?.(hasEdits); }, [hasEdits, onEditsChange]);

  const updateSalesBase = (month: number, value: string) => setSalesBases((current) => {
    const next = { ...current };
    if (value === '') delete next[month]; else next[month] = value;
    return next;
  });
  const updateReceipt = (key: string, value: string) => dispatchReceipts({ type: 'edit', key, value });
  const updateAdjustment = (key: string, value: string) => setAdjustments((current) => ({ ...current, [key]: value }));
  const resetMonth = (key: string) => {
    const remove = (current: Record<string, string>) => { const next = { ...current }; delete next[key]; return next; };
    setMonthlySales(remove); setMonthlyMargins(remove); dispatchReceipts({ type: 'reset', key }); setAdjustments(remove);
  };

  const generalAssumptions = <section className={styles.assumptionBand} aria-labelledby="projection-assumptions-title">
      <div className={styles.sectionHeading}><div><h3 id="projection-assumptions-title">{view === 'planning' ? 'Supuestos generales' : 'Supuestos editables'}</h3><p>Ventas {budgetYear} desde PPTO (provisorio), sin crecimiento adicional. Los demás años conservan las referencias históricas y el crecimiento anual compuesto. Ingresos: patrón nominal de CTO_ACUM_INGRESO, pendiente de validación; sin relación automática con OTB.</p></div></div>
      <div className={styles.assumptionGrid}>
        <label className={styles.assumptionField}>Crecimiento anual de ventas, %
          <input type="number" min="-100" max="200" step="any" value={growth} onChange={(event) => setGrowth(event.target.value)} />
          <small>Hipótesis inicial: 0%. Editable; no es regla oficial.</small>
        </label>
        <label className={styles.assumptionField}>{marginSource === 'toolbox' ? 'Margen general / manual, %' : 'Margen estimado, %'}
          <input type="number" min="0" max="100" step="any" aria-label={marginSource === 'toolbox' ? 'Margen general / manual, %' : 'Margen estimado, %'} aria-describedby="general-margin-description"
            placeholder="Ingresar margen" value={marginOverride ?? context.suggestedMargin ?? ''} onChange={(event) => setMarginOverride(event.target.value)} />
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
        <ScenarioMonthTable rows={bridge} context={context} receipts={receipts} adjustments={adjustments} onReceiptChange={updateReceipt} onAdjustmentChange={updateAdjustment} />
      </details>
    </section>;

  if (catalogLoading) return <div className={styles.emptyState} role="status">Cargando opciones reales de BigQuery...</div>;
  if (catalogError) return <div className={styles.warning} role="alert">{catalogError}</div>;
  if (!brand || !className) return <div className={styles.emptyState}>Selecciona una marca y clase disponibles.</div>;
  if (error) return <div className={styles.warning} role="alert">{error}</div>;
  if (loading || (yearsKey !== '' && loadedKey !== queryKey)) return <div className={styles.emptyState} role="status">Cargando histórico real para la simulación...</div>;

  return <div className={styles.panelStack}>
    <p className={styles.planFootnote}>Escenario compartido: Planificación y Proyecciones conservan las mismas ediciones al cambiar de pestaña o año. Cambiar marca o clase reinicia el escenario; recargar también lo reinicia.</p>
    <div className={styles.warning} role="status">Escenario simulado. Los cambios no se guardan y no representan una proyección financiera oficial.</div>
    {view === 'planning' ? <SalesBasePanel year={budgetYear} marginSource={marginSource} budget={nextYearBudget} loading={toolbox.loading} error={toolbox.error}
      onRetry={toolbox.retry} onMarginSourceChange={setMarginSource} /> : <p className={styles.planFootnote}>Ventas base {budgetYear}: PPTO (provisorio).
        {' '}Los demás años mantienen sus ventas históricas simuladas y el arrastre de stock.
        {(toolbox.error || !nextYearBudget) && ` La base PPTO no está disponible; los meses ${budgetYear} sin venta manual quedan pendientes.`}</p>}
    {view === 'planning' && marginSource === 'toolbox' && <ToolboxMarginControls budget={nextYearBudget} choice={missingMarginChoice} manual={missingManualMargin}
      historical={context.suggestedMargin} generalOverride={marginOverride !== null} onChoice={setMissingMarginChoice}
      onManual={setMissingManualMargin} onResetGeneral={() => setMarginOverride(null)} />}

    <section className={styles.band} aria-labelledby="projection-base-title">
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
    </section>

    {view === 'planning' ? <details className={styles.advancedConfig}>
      <summary className={styles.advancedSummary}>
        <strong>Configuración avanzada de simulación</strong>
        <small>Supuestos generales, meses puente y parámetros de proyección</small>
      </summary>
      <div className={styles.advancedContent}>{generalAssumptions}{bridgeSection}</div>
    </details> : generalAssumptions}

    {view === 'projection' && <details className={styles.projectionReferences} open={Object.keys(context.salesReferences).length < 12}>
      <summary>Referencia mensual de ventas ({Object.keys(context.salesReferences).length}/12 meses con señal)</summary>
      <p>VENTA_NETA agregada por mes calendario. Puede contener fallback del SQL original; cada importe es una referencia candidata. Si falta un mes, ingresa una venta base manual para {context.base?.year ?? 2026}.
        {` Estas referencias no reemplazan las ventas PPTO de ${budgetYear}; siguen alimentando los demás años.`}</p>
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
    {selectedMonths.some((row) => row.readOnly) && <p className={styles.planFootnote}>Se muestran enero a diciembre. Los meses anteriores al inicio de la simulación muestran el histórico disponible en solo lectura; los meses sin datos quedan pendientes.</p>}

    {view === 'projection' && bridgeSection}

    {view === 'planning' ? <PlanningSheet year={selectedYear} rows={selectedMonths} scenarioMonths={simulation.months} completed={selectedCompleted}
      history={history} context={context} monthlySales={monthlySales} monthlyMargins={monthlyMargins}
      comparisonYears={comparisonYears} onComparisonYearsChange={setComparisonYears}
      salesSource={marginSource} budget={nextYearBudget} showToolboxReference={showToolboxReference} onToolboxReferenceChange={setShowToolboxReference}
      showToolboxMarginReference={showToolboxMarginReference} onToolboxMarginReferenceChange={setShowToolboxMarginReference}
      inventoryTarget={<InventoryTarget year={selectedYear} months={simulation.months} context={context} inputs={inputs}
        receiptPlan={receiptPlan} settings={objectiveSettings} onSettingsChange={setObjectiveSettings} onReceiptAction={dispatchReceipts} />}
      receipts={receipts} adjustments={adjustments}
      onSalesChange={(key, value) => setMonthlySales((current) => ({ ...current, [key]: value }))}
      onMarginChange={(key, value) => setMonthlyMargins((current) => ({ ...current, [key]: value }))}
      onResetMargin={(key) => setMonthlyMargins((current) => { const next = { ...current }; delete next[key]; return next; })}
      onReceiptChange={updateReceipt} onAdjustmentChange={updateAdjustment} onResetMonth={resetMonth} /> : <>
    {(Object.keys(monthlySales).length > 0 || Object.keys(monthlyMargins).length > 0) && <p className={styles.planFootnote}>Este resultado incluye ventas o márgenes mensuales editados en Planificación; prevalecen sobre los supuestos generales.</p>}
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
      <div className={styles.sectionHeading}><div><h3 id="projection-table-title">Detalle mensual {selectedYear}</h3><p>Editar ingresos o ajustes recalcula los meses posteriores hasta 2029. Costo = venta × (1 - margen / 100).</p></div></div>
      <ScenarioMonthTable rows={selectedMonths} context={context} receipts={receipts} adjustments={adjustments} onReceiptChange={updateReceipt} onAdjustmentChange={updateAdjustment} />
    </section>
    </>}
  </div>;
}
