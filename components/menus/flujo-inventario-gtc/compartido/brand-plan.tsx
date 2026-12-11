'use client';

import { useEffect, useMemo, useState } from 'react';
import type { SemesterRule } from './semester-totals';
import { MonthlyPlanningGrid, MonthlyPlanningReferenceRow } from './monthly-planning-grid';
import type { MonthlyReadonlyRow, MonthlyReferenceRow, MonthlyValueCell } from './monthly-planning-grid';
import { PlanningHistoryRows } from './planning-history-rows';
import { ToolboxReferenceRow } from './toolbox-reference-row';
import { brandHistoricalComparison, brandHistoricalYears, brandToolboxReference } from './brand-history-references';
import type { HistoricalIndicator } from './planning-model';
import type { BrandPlanSource } from '@/lib/menus/flujo-inventario/compartido/inventory-brand-plan';
import { TOTAL_BRAND_VALUE } from '@/lib/menus/flujo-inventario/compartido/inventory-brand-plan';
import { historicalToolboxSales, historicalToolboxCosts } from '@/lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import { useToolboxSales } from './use-toolbox-sales';
import { usePlanningDataCache } from './planning-data-cache-context';
import { usePlanningRevision } from './use-planning-cache';
import { MONTHS } from './demo-data';
import { formatPlanningMargin } from './planning-number-format';
import { brandMetric, brandFinancialDays, buildBrandReferencePlan } from './brand-plan-model';
import type { BrandClassPlan, BrandMetric } from './brand-plan-model';
import { projectedFinancialDaysCell, projectedFinancialPeriodCells } from './projected-financial-days';
import { HISTORICAL_DAYS_NOTE } from './historical-days';
import styles from './flujo-inventario-gtc.module.css';
import { INVENTORY_ADJUSTMENT_FORMULA } from './projection-model';

interface Props { active: boolean; brand: string; year: number; expectedClasses: string[] }
const format = (value: number) => new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }).format(value);
const indicators: Array<{ metric: BrandMetric; label: string; unit: string }> = [
  { metric: 'sales', label: 'Venta neta proyectada', unit: 'MM CLP' },
  { metric: 'variation', label: 'Variación vs. Toolbox', unit: '%' },
  { metric: 'margin', label: 'Margen estimado (%)', unit: 'Provisional' },
  { metric: 'opening', label: 'Stock inicial', unit: 'MM CLP · Apertura' },
  { metric: 'receipts', label: 'Ingresos previstos', unit: 'MM CLP · Patrón histórico' },
  { metric: 'adjustments', label: 'Ajustes previstos', unit: 'MM CLP · Calculado' },
  { metric: 'cost', label: 'Salidas a costo', unit: 'MM CLP' },
  { metric: 'closing', label: 'Stock final proyectado', unit: 'MM CLP · Cierre' },
  { metric: 'days', label: 'Días financieros estimados', unit: 'Días · DIAS_FINAN adaptada' },
];
export function BrandPlanningPanel({ active, brand, year, expectedClasses }: Props) {
  const [source, setSource] = useState<BrandPlanSource | null>(null);
  const [loadedKey, setLoadedKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [comparisonYears, setComparisonYears] = useState<number[]>([]);
  const [showToolboxReference, setShowToolboxReference] = useState(true);
  const [showToolboxMarginReference, setShowToolboxMarginReference] = useState(false);
  const planningDataCache=usePlanningDataCache();
  const planningFetch=planningDataCache.fetch;
  const revision = usePlanningRevision('all');
  const key = brand + '|' + String(year) + '|' + String(attempt) + '|' + revision;
  const sales2024 = useToolboxSales(active && year === 2027, brand, TOTAL_BRAND_VALUE, 2024);
  const sales2025 = useToolboxSales(active && year === 2027, brand, TOTAL_BRAND_VALUE, 2025);
  const historicalSales = { ...sales2024.values, ...sales2025.values };
  const historicalCosts = { ...sales2024.costValues, ...sales2025.costValues };
  const plan = useMemo(() => source ? buildBrandReferencePlan(source, expectedClasses) : null, [source, expectedClasses]);
  const availableYears = useMemo(() => plan ? brandHistoricalYears(plan).filter((historicalYear) => historicalYear < year) : [], [plan, year]);
  const toolboxReference = useMemo(() => plan && source ? brandToolboxReference(plan, source) : null, [plan, source]);
  useEffect(() => {
    if (!active || !brand || year !== 2027 || loadedKey === key) return;
    const controller = new AbortController();
    setError(null); setSource(null);
    const params = new URLSearchParams({ marca: brand, anio: String(year) });
    planningFetch('/api/inventory-brand-plan?' + params, attempt > 0)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || 'No se pudo consultar Total marca.');
        if (body.source !== 'bigquery' || body.brand !== brand || body.year !== 2027 || body.scenario !== '2027_E'
          || !Array.isArray(body.classes) || body.classes.some((item: BrandPlanSource['classes'][number]) =>
            typeof item.className !== 'string' || !Array.isArray(item.history) || !Array.isArray(item.blocked)
            || !Array.isArray(item.warnings) || (item.budget !== null && !Array.isArray(item.budget?.rows)))) {
          throw new Error('Respuesta de Total marca incompatible con la selección.');
        }
        return body as BrandPlanSource;
      })
      .then((body) => { if (!controller.signal.aborted) { setSource(body); setLoadedKey(key); } })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Error de lectura.'); });
    return () => controller.abort();
  }, [active, brand, year, loadedKey, key,planningFetch]);
  if (year !== 2027) return <p className={styles.warning} role="status">Total marca está disponible para 2027 en esta versión. Selecciona 2027 o una clase individual.</p>;
  if (error) return <div className={styles.warning} role="alert">{error} <button type="button" className={styles.targetButton} onClick={() => setAttempt((value) => value + 1)}>Reintentar Total marca</button></div>;
  if (!plan || !source || loadedKey !== key) return <div className={styles.emptyState} role="status">Cargando las clases reales y sus bases de referencia...</div>;
  const summary = [
    { label: 'Venta proyectada del año', value: plan.summary.sales, unit: 'MM CLP' },
    { label: 'Margen comercial del año', value: plan.summary.margin, unit: '%' },
    { label: 'Ingresos previstos del año', value: plan.summary.receipts, unit: 'MM CLP' },
    { label: 'Stock final de diciembre', value: plan.summary.closing, unit: 'MM CLP' },
  ];
  const valueCells = (metric: BrandMetric, classPlan?: BrandClassPlan): MonthlyValueCell[] => MONTHS.map((monthName, index) => {
    const month = index + 1;
    if (metric === 'days') return projectedFinancialDaysCell(brandFinancialDays(plan, month, classPlan));
    const amount = brandMetric(plan, metric, month, classPlan);
    const unit = metric === 'margin' ? 'margin' as const : metric === 'variation' ? 'percent' as const : 'money' as const;
    const row = classPlan?.months.find((item) => item.year === 2027 && item.month === month);
    const explanation = [
      monthName + ' 2027. ' + (classPlan ? classPlan.className + (classPlan.included ? ' incluida.' : ' no incluida: ' + classPlan.reasons.join(' ')) : 'Suma de las mismas clases incluidas; total de referencia.'),
      metric === 'receipts' ? row?.receiptsOrigin ?? 'Patrones históricos por clase, no OTB ni recepciones oficiales 2027.' : '',
      metric === 'margin' ? 'Razón (ventas - costo) / ventas; no promedio de porcentajes.' : '',
      metric === 'adjustments' ? INVENTORY_ADJUSTMENT_FORMULA : '',
    ].filter(Boolean).join(' ');
    return { kind: 'value', value: amount, unit, provenance: explanation,
      emptyLabel: metric === 'margin' || metric === 'variation' ? 'No calculable' : 'Pendiente',
      negative: metric === 'closing' && amount !== null && amount < 0 };
  });
  const periodCells = (metric: BrandMetric, classPlan?: BrandClassPlan) => metric === 'days'
    ? projectedFinancialPeriodCells(month => brandFinancialDays(plan, month, classPlan)) : undefined;
  const semester = (metric: BrandMetric, classPlan?: BrandClassPlan): SemesterRule => {
    const points = (kind: BrandMetric) => MONTHS.map((_, index) => ({ month: index + 1, value: brandMetric(plan, kind, index + 1, classPlan) }));
    if (metric === 'margin') return { rule: 'margin', sales: points('sales'), cost: points('cost') };
    if (metric === 'variation') return { rule: 'variation', sales: points('sales'), reference: points('toolbox') };
    if (metric === 'opening' || metric === 'closing' || metric === 'days') return { rule: metric, values: points(metric) };
    return { rule: 'sum', values: points(metric) };
  };

  const breakdown = (metric: BrandMetric): MonthlyReferenceRow[] | undefined => expanded ? plan.classes.map((item) => ({
    id: metric + '-' + item.className, label: item.className, hierarchy: true,
    description: item.included ? 'Clase incluida en el total' : item.reasons.join(' '),
    note: item.included ? undefined : 'No incluida · Pendiente', cells: valueCells(metric, item), semester: semester(metric, item), periodCells: periodCells(metric, item),
    attributes: { 'data-class-indicator': metric, 'data-class-name': item.className },
  })) : undefined;
  const historicalRows = (indicator: HistoricalIndicator, label: string) => <PlanningHistoryRows
    years={availableYears.filter((historicalYear) => comparisonYears.includes(historicalYear))}
    months={MONTHS.map((_, index) => index + 1)} history={[]} indicator={indicator} label={label}
    comparison={(historicalYear, month, kind) => kind === 'sales' && (historicalYear === 2024 || historicalYear === 2025)
      ? historicalToolboxSales(historicalSales, historicalYear, month) : kind === 'cost' && (historicalYear === 2024 || historicalYear === 2025)
        ? historicalToolboxCosts(historicalCosts, historicalYear, month) : brandHistoricalComparison(plan, historicalYear, month, kind)} />;
  const scopeLabel = 'Mismas clases incluidas: ' + plan.included.map((item) => item.className).join(', ') + '.';
  const gridRows: MonthlyReadonlyRow[] = indicators.map(({ metric, label, unit }) => ({
    id: metric, label, unit, kind: 'calculated',
    groupStart: metric === 'sales' ? 'commercial' : metric === 'opening' ? 'inventory' : undefined,
    emphasis: metric === 'sales' ? 'sales' : metric === 'closing' ? 'closing' : metric === 'days' ? 'days' : undefined,
    cells: valueCells(metric), semester: semester(metric), periodCells: periodCells(metric), breakdown: breakdown(metric), attributes: { 'data-total-indicator': metric },
    references: metric === 'sales' ? <>
      {showToolboxReference && <><ToolboxReferenceRow budget={toolboxReference} months={MONTHS.map((_, index) => index + 1)}
        scopeLabel={scopeLabel} totalIndicator="toolbox" />
        {breakdown('toolbox')?.map((item) => <MonthlyPlanningReferenceRow key={item.id} row={item} />)}</>}
      {historicalRows('sales', 'Venta neta')}
    </> : metric === 'margin' ? <>
      {showToolboxMarginReference && <ToolboxReferenceRow budget={toolboxReference} months={MONTHS.map((_, index) => index + 1)} kind="margin" scopeLabel={scopeLabel} />}
      {historicalRows('margin', 'Margen referencial')}
    </> : metric === 'days' ? historicalRows('days', 'Días de inventario históricos') : metric === 'receipts' || metric === 'cost' || metric === 'closing'
      ? historicalRows(metric, metric === 'receipts' ? 'Ingresos de mercadería' : metric === 'cost' ? 'Salidas a costo' : 'Stock final') : undefined,
  }));


  return <div className={styles.panelStack}>
    <div className={styles.brandPlanHeading}><div><h3>Total marca · {brand} · 2027</h3><p>Solo lectura · Estimado 2027_E — Toolbox · Ejecución {source.executionDate ?? 'sin datos'}</p></div>
    </div>
    <p className={styles.brandPlanNotice}>Consolidado de referencia. No incorpora ediciones manuales de otras clases. Al volver a la clase individual seleccionada se conservan sus cambios.
      {' '}Simulación, no total financiero certificado. Crecimiento general 0%; ajustes calculados como stock final - stock inicial - ingresos + salidas a costo; ingresos sugeridos desde históricos y cierres candidatos.</p>
    <div className={plan.partial ? styles.warning : styles.planFootnote} role="status">
      <strong>{plan.partial ? 'Consolidado parcial' : 'Consolidado de referencia'}</strong>: {plan.included.length}/{plan.classes.length} clases incluidas.
      {' '}Incluidas: {plan.included.map((item) => item.className).join(', ') || 'ninguna'}.
      {plan.excluded.length > 0 && <> Pendientes: {plan.excluded.map((item) => item.className).join(', ')}. Sus importes no se convierten en cero.</>}
    </div>
    {plan.classes.some((item) => item.months.some((row) => row.year === 2027 && row.closing !== null && row.closing < 0)) && <p className={styles.scenarioMissing} role="status">Stock proyectado negativo en alguna clase; consulta el desglose. No se aplican correcciones automáticas.</p>}
    <section className={styles.kpiGrid} aria-label="Resumen Total marca 2027">{summary.map((item) => <div key={item.label} className={styles.kpi}>
      <span className={styles.kpiLabel}>{item.label}</span><strong>{item.value === null ? 'Pendiente' : item.unit === '%' ? formatPlanningMargin(item.value) : format(item.value)} {item.value !== null && <small>{item.unit}</small>}</strong>
      <span className={styles.kpiDetail}>{plan.partial ? 'Alcance parcial: mismas clases incluidas' : 'Escenario de referencia'}</span>
    </div>)}</section>
    {(sales2024.loading || sales2025.loading) && <p className={styles.planFootnote} role="status">Consultando ventas históricas Toolbox: ANO_2 = 2024 y 2025.</p>}
    {(sales2024.error || sales2025.error) && <p className={styles.warning} role="alert">Ventas históricas Toolbox: {sales2024.error || sales2025.error}
      <button type="button" className={styles.targetButton} onClick={() => { sales2024.retry(); sales2025.retry(); }}>Reintentar ventas históricas</button></p>}
    {comparisonYears.length > 0 && <p className={styles.planFootnote}>{HISTORICAL_DAYS_NOTE}</p>}
    <MonthlyPlanningGrid mode="brand-total" id="gtc-brand-plan-matrix" year={2027}
      months={MONTHS.map((_, index) => ({ month: index + 1 }))} rows={gridRows} regionLabel="Hoja Total marca 2027"
      disclosure={{ expanded, onToggle: () => setExpanded((value) => !value) }}
      comparisons={{ availableYears, selectedYears: availableYears.filter((historicalYear) => comparisonYears.includes(historicalYear)), onYearsChange: setComparisonYears,
        toolbox: { enabled: Boolean(toolboxReference && toolboxReference.availability !== 'missing'), visible: showToolboxReference, onChange: setShowToolboxReference },
        toolboxMargin: { enabled: Boolean(toolboxReference && toolboxReference.availability !== 'missing'), visible: showToolboxMarginReference, onChange: setShowToolboxMarginReference },
      }} />
    <p className={styles.planFootnote}>Margen ponderado por importes. Variación frente a Toolbox sobre las mismas clases incluidas. Días provisionales calculados sobre costos futuros consolidados; no se suman ni promedian días individuales.</p>
    <details className={styles.projectionWarnings}><summary>Origen de las clases y advertencias</summary>
      <ul>{plan.classes.map((item) => <li key={item.className}><strong>{item.className}</strong>: {item.included ? 'incluida' : 'pendiente'} · Cierre candidato {item.basePeriod ?? 'no disponible'}.
        {item.reasons.map((reason) => <p key={reason}>{reason}</p>)}
        <details><summary>Procedencia y calidad de {item.className}</summary>
          <p>Ventas y márgenes 2027: Toolbox. Ingresos: patrón mensual histórico. 2028–2029 mantienen la simulación histórica con crecimiento 0%, solo para continuar saldos y calcular días.</p>
          <ul>{[...new Set(item.warnings)].map((warning) => <li key={warning}>{warning}</li>)}</ul>
        </details></li>)}</ul>
      {plan.warnings.map((warning) => <p key={warning} role="status">{warning}</p>)}
    </details>
  </div>;
}
