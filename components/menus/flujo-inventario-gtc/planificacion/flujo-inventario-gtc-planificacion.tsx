'use client';

import { usePlanningScenarioRuntime } from '../compartido/planning-scenario-runtime-provider';
import { usePlanningScopeEditor } from '../compartido/planning-scenario-type-editor';
import { planningRuntimeChartMonths } from '../compartido/planning-scenario-runtime-presentation';
import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { planningRuntimeContextKey, planningRuntimeEntryCurrent, planningRuntimeEntryReadable, readOnlyPlanningRows, PLANNING_SCENARIO_READ_NOTICE } from '../compartido/planning-scenario-runtime';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { BusinessField, BusinessMonthPlans, BusinessPlanEntry } from '@/lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import type { InventoryBudget, SalesSource } from '@/lib/menus/flujo-inventario/compartido/inventory-budget';
import type { InventoryMonth } from '../compartido/demo-data';
import { MONTHS } from '../compartido/demo-data';
import { usePlanningDisplay } from '../compartido/planning-display';
import { canEditCollectionTotal } from '../compartido/collection-planning-state';
import { formatPlanningMoney, formatPlanningMargin } from '../compartido/planning-number-format';
import { PlanningCharts } from '../compartido/planning-charts';
import { calculatePlanningFinancialDays, planningFinancialDaysCell, planningFinancialPeriodCells, PLANNING_FINANCIAL_DAYS_FORMULA } from '../compartido/planning-financial-days';
import { availableHistoricalYears, historicalComparison, salesFromVariation, summarizePlan, variationFromSales } from '../compartido/planning-model';
import type { SemesterRule, SemesterSeries } from '../compartido/semester-totals';
import { adaptSegmentPlanningRows } from '../compartido/segment-planning-adapter';
import { useSegmentPlanningPresentation } from '../compartido/segment-reconstruction-2026-panel';
import { PlanningFinancialSummary } from '../compartido/planning-financial-summary';
import { generalSummary } from '../compartido/planning-financial-summary-source';
import { PlanningSheetNavigation } from '../compartido/planning-sheet-header';
import { planningSheetState } from '../compartido/planning-sheet-state';
import headerStyles from '../compartido/planning-sheet-header.module.css';
import type { GeneralSummaryBinding } from '../compartido/planning-financial-summary-source';
import { MonthlyPlanningGrid, periodValueCell } from '../compartido/monthly-planning-grid';
import { presentBusinessRows } from '../compartido/planning-business-presentation';
import type { MonthlyGridCell, MonthlyGridRow, MonthlyReferenceRow, MonthlyValueCell } from '../compartido/monthly-planning-grid';
import { PlanningHistoryRows } from '../compartido/planning-history-rows';
import { ToolboxReferenceRow } from '../compartido/toolbox-reference-row';
import type { ProjectionContext, ScenarioMonth } from '../compartido/projection-model';
import type { CalendarScenarioMonth } from '../compartido/scenario-year';
import type { SourcedSalesValues, ToolboxSalesResponse, SalesMarginBases } from '@/lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import { planningBusinessBreakdown, historicalToolboxSales, historicalToolboxCosts } from '@/lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import { previousYearSalesReference } from '../compartido/scenario-year';
import { INVENTORY_ADJUSTMENT_FORMULA } from '../compartido/projection-model';
import { HISTORICAL_MEAN_RECEIPT_METHOD } from '../compartido/general-receipt-forecast';
import { generalAccountingMarginRow } from '../compartido/general-accounting-margin-row';
import { withHybridGeneralRoyalty } from '../compartido/hybrid-general-royalty';
import { generalProjectedGmroi } from '../compartido/general-projected-gmroi';
import { generalCoverageDays } from '../compartido/planning-coverage-adapter';
import { generalHistoricalRatios, PLANNING_COVERAGE_DAYS_FORMULA, PLANNING_GMROI_FORMULA } from '../compartido/general-historical-ratios';
import type { HistoricalRatioScope } from '../compartido/general-historical-ratios';
import type { AccountingMarginResponse } from '@/lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import { useSalesBusinessDetails } from '../compartido/use-sales-business-details';
import { generalMonthProvenance } from '../compartido/planning-month-provenance';
import styles from '../compartido/flujo-inventario-gtc.module.css';

interface PlanningSheetProps {
  financialSummaryBinding?: GeneralSummaryBinding;
  scenarioInformation?: ReactNode;
  historicalRatioScope?: HistoricalRatioScope;
  historicalAccountingMargin?: AccountingMarginResponse | null;
  historicalAccountingError?: string | null;
  hybridRoyalty?: AccountingMarginResponse | null;
  hybridRoyaltyError?: string | null;
  planningSummary?: ReactNode;
  navigation?: ReactNode;
  planningTools?: ReactNode;
  preparedBusinessDetails?: {
    names: Array<string | null>; loading: boolean; error: string | null; retry: () => void;
    origin: (period: string, name: string | null, field: BusinessField) => string;
    receiptSuggestion?: (period: string) => number | null | undefined;
    adjustmentValue?: (period: string) => string | undefined;
    adjustmentOrigin?: (period: string) => string;
    onAdjustmentChange?: (period: string, raw: string) => void;
    suggestion: (period: string, name: string | null, field: BusinessField) => number | null | undefined;
  };
  local?: { adjustments: Record<string, string>; onAdjustmentChange: (key: string, value: string) => void; references?: ReactNode;
    salesReferences?: ReactNode; marginReferences?: ReactNode; openingReferences?: ReactNode; receiptReferences?: ReactNode;
    businessNames?: Array<string | null>; businessReferences?: Partial<Record<BusinessField, MonthlyReferenceRow[]>>;
    businessOrigin?: (month: number, name: string | null) => string;
    plannedOrigin?: (month: number, field: 'sales' | 'margin') => string };
  businessMonths: BusinessMonthPlans;
  editedBusinessMonths: string[];
  onBusinessChange: (key: string, name: string | null, field: BusinessField, raw: string, entries: BusinessPlanEntry[]) => void;
  sourcedSales?: SourcedSalesValues;
  sourcedCosts?: SourcedSalesValues;
  salesSourceResponse: ToolboxSalesResponse | null;
  salesScenario: string;
  year: number;
  rows: CalendarScenarioMonth[];
  scenarioMonths: ScenarioMonth[];
  history: InventoryMonth[];
  context: ProjectionContext;
  monthlySales: Record<string, string>;
  monthlyMargins: Record<string, string>;
  monthlyCosts: Record<string, string>;
  salesMarginBases: SalesMarginBases;
  receipts: Record<string, string>;
  comparisonYears: number[];
  onComparisonYearsChange: (years: number[]) => void;
  salesSource: SalesSource;
  budget: InventoryBudget | null;
  showToolboxReference: boolean;
  onToolboxReferenceChange: (visible: boolean) => void;
  showToolboxMarginReference: boolean;
  onToolboxMarginReferenceChange: (visible: boolean) => void;
  onSalesChange: (key: string, value: string) => void;
  onMarginChange: (key: string, value: string) => void;
  onResetMargin: (key: string) => void;
  onCostChange: (key: string, value: string) => void;
  onResetCost: (key: string) => void;
  onReceiptChange: (key: string, value: string) => void;
  onResetMonth: (key: string) => void;
}

const format = (value: number | null | undefined) => value === null || value === undefined || !Number.isFinite(value)
  ? 'Pendiente' : new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }).format(value);
const inputSuggestion = (value: number | null) => value === null ? '' : Number(value.toFixed(2));

export function PlanificacionFlujoInventario(props: PlanningSheetProps) {
  const runtime=usePlanningScenarioRuntime();
  const experimental=!!runtime?.enabled&&props.year===2026&&!!props.historicalRatioScope&&!props.local&&!props.preparedBusinessDetails;
  const heldEntry=experimental&&runtime?.active.context===planningRuntimeContextKey(props.historicalRatioScope!,runtime?.identity)?runtime.active.entry:null;
  const entry=runtime&&planningRuntimeEntryReadable(heldEntry,runtime.identity,runtime.hybridInventorySources?.authorized()??false)?heldEntry:null;
  const canEdit=!!runtime?.editing&&planningRuntimeEntryCurrent(entry);
  const leaseCurrent=Boolean(planningRuntimeEntryCurrent(entry));
  const retainedHybrid=runtime?.selectedModel==='hybrid'&&!!entry&&!entry.saved&&!leaseCurrent;
  const reconstruction = useSegmentPlanningPresentation();
  const { local } = props;
  const prepared = props.preparedBusinessDetails;
  const { moneyDecimals } = usePlanningDisplay();
  const { year, rows, scenarioMonths, history, context, monthlySales, monthlyMargins, monthlyCosts, salesMarginBases, receipts,
    comparisonYears, onComparisonYearsChange, salesSource, budget, showToolboxReference, onToolboxReferenceChange,
    showToolboxMarginReference, onToolboxMarginReferenceChange,
    onSalesChange, onMarginChange, onResetMargin, onCostChange, onResetCost, onReceiptChange, onResetMonth } = props;
  const [variationDrafts, setVariationDrafts] = useState<Record<string, string>>({});
  const [showBusinessDetails, setShowBusinessDetails] = useState(false);
  const [showMarginDetails, setShowMarginDetails] = useState(false);
  const [showCostDetails, setShowCostDetails] = useState(false);
  const isCollection = Boolean(prepared);
  useEffect(() => { if (isCollection) setShowBusinessDetails(true); }, [isCollection]);
  const businessDetails = useSalesBusinessDetails(!entry?.saved && !reconstruction && !prepared && !local && (showBusinessDetails || showMarginDetails || showCostDetails), props.salesSourceResponse, props.salesScenario);
  const businessStatus = prepared ?? businessDetails;
  const editedSalesRows = rows.filter(row => !row.readOnly && (monthlySales[`${row.year}-${row.month}`] !== undefined));
  const { sales: adjustedBusinessDetails, margins: marginDetails, costs: costDetails } = planningBusinessBreakdown(businessDetails.rows, businessDetails.costs, {
    salesTotals: Object.fromEntries(editedSalesRows.map(row => [`${row.year}-${row.month}`, row.sales])),
    salesCosts: Object.fromEntries(editedSalesRows.map(row => [`${row.year}-${row.month}`, row.cost])),
    marginTotals: Object.fromEntries(rows.filter(row => !row.readOnly
      && (monthlyMargins[`${row.year}-${row.month}`] !== undefined || row.marginOrigin?.includes('manual general')))
      .map(row => [`${row.year}-${row.month}`, row.margin])),
    costTotals: Object.fromEntries(rows.filter(row => !row.readOnly && (monthlyCosts[`${row.year}-${row.month}`] !== undefined))
      .map(row => [`${row.year}-${row.month}`, row.cost])), marginBases: salesMarginBases,
  });
  const businessNames = [...new Set([
    ...(prepared?.names ?? []),
    ...(local?.businessNames ?? []),
    ...adjustedBusinessDetails.map(detail => detail.businessDetail),
    ...Object.entries(props.businessMonths).filter(([key]) => key.startsWith(year + '-')).flatMap(([, entries]) => entries.map(entry => entry.name)),
  ])].sort((a, b) => (a ?? 'Sin negocio informado').localeCompare(b ?? 'Sin negocio informado', 'es-CL'));
  const businessFigures = (key: string): BusinessPlanEntry[] => businessNames.map(name => {
    const saved = props.businessMonths[key];
    if (prepared || local) return saved?.find(entry => entry.name === name) ?? { name, sales: null, cost: null, margin: null };
    if (saved) return saved.find(entry => entry.name === name) ?? { name, sales: 0, cost: 0, margin: null };
    const fromSource = (details: typeof adjustedBusinessDetails) => {
      const detail = details.find(detail => detail.businessDetail === name);
      return detail ? detail.months[key]?.value ?? null
        : details.length && details.every(item => typeof item.months[key]?.value === 'number' && Number.isFinite(item.months[key].value)) ? 0 : null;
    };
    return { name, sales: fromSource(adjustedBusinessDetails), cost: fromSource(costDetails),
      margin: marginDetails.find(detail => detail.businessDetail === name)?.months[key]?.value ?? null };
  });
  const summary = summarizePlan(rows, year);
  const availableYears = availableHistoricalYears(history).filter((historicalYear) => historicalYear < year);
  const visibleYears = availableYears.filter((historicalYear) => comparisonYears.includes(historicalYear));
  const usesToolbox = salesSource === 'toolbox' && year === 2027;
  const historicalRows = (indicator: 'sales' | 'margin' | 'receipts' | 'cost' | 'closing' | 'days', concept: string) => (
    <PlanningHistoryRows years={visibleYears} months={rows.map((row) => row.month)} history={history} indicator={indicator} label={concept}
      comparison={indicator === 'sales' || indicator === 'cost' ? (historicalYear, month, kind) => historicalYear === 2024 || historicalYear === 2025
        ? kind === 'cost' ? historicalToolboxCosts(props.sourcedCosts, historicalYear, month) : historicalToolboxSales(props.sourcedSales, historicalYear, month)
        : historicalComparison(history, historicalYear, month, kind) : undefined} />
  );
  const referenceFor = (month: number) => {
    const reference = context.salesReferences[month];
    return reference ? history.find((row) => row.year === reference.year && row.month === month) : undefined;
  };
  const variationReferenceFor = (month: number) =>
    previousYearSalesReference(scenarioMonths, history, year, month, props.sourcedSales);
  const forgetDraft = (key: string) => setVariationDrafts((current) => {
    const next = { ...current }; delete next[key]; return next;
  });
  const label = (concept: string, row: ScenarioMonth) => `${concept} ${MONTHS[row.month - 1]} ${row.year}`;
  const kpis = [
    { label: 'Venta proyectada del año', value: summary.sales, unit: 'MM CLP' },
    { label: 'Margen estimado del año', value: summary.margin, unit: '%', detail: 'Derivado de venta y costo anual' },
    { label: 'Ingresos previstos del año', value: summary.receipts, unit: 'MM CLP' },
    { label: 'Stock final de diciembre', value: summary.closing, unit: 'MM CLP' },
  ];

  const value = (amount: number | null | undefined, provenance: string, extra: Partial<MonthlyValueCell> = {}): MonthlyValueCell =>
    ({ kind: 'value', value: amount, provenance, ...extra });
  const businessRows = (field: BusinessField): MonthlyReferenceRow[] => {
    const shared = year===2026&&props.historicalRatioScope?.year===2026&&!reconstruction&&!local&&!prepared;
    const result: MonthlyReferenceRow[] = businessNames.map(name => {
    const concept = field === 'sales' ? 'Venta neta' : field === 'cost' ? 'Salidas a costo' : 'Margen';
    const series = (column: 'sales' | 'cost') => rows.map(row => ({ month: row.month,
      value: businessFigures(`${row.year}-${row.month}`).find(entry => entry.name === name)![column] }));
    return { id: JSON.stringify([field + '-business', name]), label: name ?? 'Sin negocio informado', hierarchy: true, ...(shared ? {business:{originalName:name}} : {}),
      description: `${concept} por negocio. Editar un mes actualiza el total mensual y los saldos posteriores.`,
      note: local ? field === 'cost' ? 'Calculado · Plan local' : 'Planificado · Editable' : 'Editable por mes', months: rows.map(row => row.month),
      attributes: { 'data-business-detail': name ?? '__MISSING__', 'data-business-indicator': field },
      cells: rows.map((row): MonthlyGridCell => {
        const key = `${row.year}-${row.month}`;
        const entries = businessFigures(key), entry = entries.find(item => item.name === name)!;
        const origin = prepared ? prepared.origin(key, name, field) : local?.businessOrigin ? local.businessOrigin(row.month, name)
          : props.businessMonths[key] ? 'Plan por negocio · Incluido en el total mensual' : 'Detalle de Toolbox · ' + (name ?? 'Sin negocio informado');
        if (local && field === 'cost') return value(entry.cost, origin + ' · Calculado con venta y margen del negocio.');
        if (row.readOnly) return value(entry[field], origin + ' · Histórico de solo lectura', { unit: field === 'margin' ? 'margin' : 'money' });
        const signedDerived = Boolean(prepared && (entry.sales!==null&&entry.sales<0 || entry.cost!==null&&entry.cost<0));
        const signedRestriction = signedDerived ? ' Importe derivado con signo: edición de este negocio restringida para conservar el valor original; puede restaurarse. No se admiten ventas ni costos manuales negativos.' : '';
        const derivedOutsideRange = entry.drafts?.[field] === undefined && entry[field] !== null
          && (entry[field]! < 0 || (field === 'margin' && entry[field]! > 100));
        return { kind: 'editable', props: { label: `${concept} ${name ?? 'Sin negocio informado'} ${MONTHS[row.month - 1]} ${year}`,
          unit: field === 'margin' ? 'margin' : 'money', min: derivedOutsideRange ? undefined : 0,
          max: field === 'margin' && !derivedOutsideRange ? 100 : undefined,
          manual: entry.drafts?.[field] !== undefined, value: entry.drafts?.[field] ?? entry[field] ?? '',
          disabled: signedDerived || Boolean(local && !props.businessMonths[key] && (monthlySales[key] !== undefined || monthlyMargins[key] !== undefined)),
          placeholder: prepared && entry[field] === null && entry.drafts?.[field] === undefined
            && prepared.suggestion(key, name, field) !== null && prepared.suggestion(key, name, field) !== undefined
            ? 'Sugerido: ' + (field === 'margin' ? formatPlanningMargin(prepared.suggestion(key, name, field)!)
              : formatPlanningMoney(prepared.suggestion(key, name, field)!, moneyDecimals)) : 'Pendiente',
          exactValue: field === 'margin' ? undefined : entry[field], origin: origin + signedRestriction,
          onChange: raw => props.onBusinessChange(key, name, field, raw, entries) } };
      }),
      semester: field === 'margin' ? { rule: 'margin', sales: series('sales'), cost: series('cost') }
        : { rule: 'sum', values: series(field) },
    };
    });
    return shared ? presentBusinessRows(result) : result;
  };
  const gridRows: MonthlyGridRow[] = [
    { id: 'sales', label: 'Venta neta proyectada', unit: local ? 'Planificado · MM CLP' : 'Total · MM CLP', kind: 'editable', groupStart: 'commercial', emphasis: 'sales',
      disclosure: local && !businessNames.length ? undefined : { expanded: showBusinessDetails, onToggle: () => setShowBusinessDetails(current => !current), label: 'Desplegar detalle de Venta neta proyectada por NEGOCIO_DETALLE' },
      breakdown: showBusinessDetails ? [...businessRows('sales'), ...(local?.businessReferences?.sales ?? [])] : undefined,
      breakdownNote: local ? 'Plan local por negocio. Base = toda la Marca/Clase; Estimado = propuesta no adoptada. Si ya existe un total manual sin desglose, consérvelo o adopte con reemplazo explícito. Complete los negocios pendientes antes de editar un total proporcional.' : businessStatus.loading ? 'Cargando detalle por negocio...'
        : businessStatus.error ? <span role="alert">No se pudo cargar el detalle por negocio: {businessStatus.error}{' '}
          <button type="button" className={styles.targetButton} onClick={businessStatus.retry}>Reintentar detalle</button></span>
        : businessNames.length === 0 ? 'Sin detalle por negocio disponible para estos filtros y escenarios.'
        : 'Puedes editar cada negocio: el total mensual suma sus ventas. Editar una venta conserva el margen de ese negocio y recalcula su costo. Editar el total distribuye la venta proporcionalmente; Restaurar mes recupera la base.',
      cells: rows.map((row) => {
        const key = row.year + '-' + row.month;
        return { kind: 'editable', props: { label: label('Venta neta', row) + ' en MM CLP', min: prepared && row.sales!==null && row.sales<0 ? undefined : 0, manual: monthlySales[key] !== undefined,
          disabled: Boolean(prepared && !canEditCollectionTotal(businessFigures(key), 'sales') || local && props.businessMonths[key] && (row.sales === null || row.sales <= 0)),
          value: monthlySales[key] ?? row.sales ?? '', origin: local?.plannedOrigin ? local.plannedOrigin(row.month, 'sales') : monthlySales[key] !== undefined ? 'Manual mensual'
            : row.salesOrigin.startsWith('Plan guardado en BigQuery') ? row.salesOrigin : 'Sugerida: ' + row.salesOrigin,
          exactValue: row.sales, onChange: (raw) => { forgetDraft(key); onSalesChange(key, raw); } } };
      }), references: <>{local?.salesReferences}{showToolboxReference && <ToolboxReferenceRow budget={budget} months={rows.map((row) => row.month)} />}{historicalRows('sales', 'Venta neta')}</> },
    { id: 'variation', label: 'Variación vs. referencia',
      unit: `% · Año anterior ${year - 1}`, kind: 'editable',
      description: '((Venta neta del año planificado / venta neta del mismo mes del año anterior) - 1) × 100.',
      cells: rows.map((row) => {
        const key = row.year + '-' + row.month;
        const reference = variationReferenceFor(row.month);
        const zeroBase = reference?.value === 0;
        const variation = variationFromSales(reference?.value, row.sales);
        return { kind: 'editable', props: { unit: 'percent', label: label('Variacion de venta', row) + ' en porcentaje', min: -100,
          disabled: !reference || zeroBase || Boolean(prepared && !canEditCollectionTotal(businessFigures(key),'sales')), manual: monthlySales[key] !== undefined,
          value: variationDrafts[key] ?? variation ?? '', placeholder: zeroBase ? 'No calculable' : reference ? 'Pendiente' : 'Sin referencia',
          origin: zeroBase ? 'No calculable: la venta neta del año anterior es cero. Ingrese la venta por monto.' : reference
            ? '((Venta neta ' + row.year + ' / venta neta ' + reference.year + ') - 1) × 100. Base ' + MONTHS[row.month - 1] + ' ' + reference.year + ': ' + format(reference.value)
              + ' MM CLP. Origen: ' + reference.origin
            : 'Sin venta neta del mismo mes del año anterior; ingresar la venta por monto',
          onBlur: () => forgetDraft(key), onChange: (raw) => {
            setVariationDrafts((current) => ({ ...current, [key]: raw }));
            const sales = salesFromVariation(reference?.value, raw.trim() === '' ? null : Number(raw));
            onSalesChange(key, sales === null ? '' : String(sales));
          } } };
      }) },
    { id: 'margin', label: 'Margen estimado (%)', unit: local ? 'Planificado · Supuesto' : 'Provisional', kind: 'editable',
      disclosure: local && !businessNames.length ? undefined : { expanded: showMarginDetails, onToggle: () => setShowMarginDetails(current => !current), label: 'Desplegar detalle de Margen estimado por NEGOCIO_DETALLE' },
      breakdown: showMarginDetails ? [...businessRows('margin'), ...(local?.businessReferences?.margin ?? [])] : undefined,
      breakdownNote: local ? 'El margen total se calcula desde las ventas y los costos de todos los negocios. Los porcentajes no se suman. La propuesta utiliza el margen agregado de cada negocio como hipótesis editable.' : businessStatus.loading ? 'Cargando detalle de margen por negocio...'
        : businessStatus.error ? <span role="alert">No se pudo cargar el detalle por negocio: {businessStatus.error}{' '}
          <button type="button" className={styles.targetButton} onClick={businessStatus.retry}>Reintentar detalle</button></span>
        : businessNames.length === 0 ? 'Sin detalle por negocio disponible para estos filtros y escenarios.'
        : 'Editar el margen de un negocio recalcula su costo. El margen total usa (suma de ventas - suma de costos) / suma de ventas; los porcentajes no se suman. Los totales semestrales y anuales siguen la misma regla.',
      cells: rows.map((row) => {
        const key = row.year + '-' + row.month;
        const costIsManual = monthlyCosts[key] !== undefined;
        const hasHeldMargin = salesMarginBases[key] !== undefined || (row.margin !== null && (row.margin < 0 || row.margin > 100));
        return { kind: 'editable', props: { unit: 'margin', label: label('Margen estimado', row) + ' en porcentaje', min: costIsManual || hasHeldMargin ? undefined : 0, max: costIsManual || hasHeldMargin ? undefined : 100,
          disabled: Boolean(prepared && !canEditCollectionTotal(businessFigures(key), 'margin') || local && props.businessMonths[key] && row.sales === null),
          manual: !costIsManual && (hasHeldMargin || monthlyMargins[key] !== undefined), value: costIsManual || hasHeldMargin ? row.margin ?? '' : monthlyMargins[key] ?? row.margin ?? '', origin: local?.plannedOrigin ? local.plannedOrigin(row.month, 'margin') : row.marginOrigin ?? 'Supuesto general',
          placeholder: usesToolbox && monthlyMargins[key] === undefined && row.margin === null ? 'No calculable' : 'Pendiente',
          onRestore: !props.businessMonths[key] && !costIsManual && (hasHeldMargin || monthlyMargins[key] !== undefined) ? () => onResetMargin(key) : undefined,
          restoreLabel: label('Restaurar margen sugerido', row), onChange: (raw) => onMarginChange(key, raw) } };
      }), references: <>{local?.marginReferences}{showToolboxMarginReference && <ToolboxReferenceRow budget={budget} months={rows.map((row) => row.month)} kind="margin" />}{historicalRows('margin', 'Margen referencial')}</> },
    { id: 'opening', label: 'Stock inicial', unit: 'MM CLP · Apertura', kind: 'calculated', groupStart: 'inventory',
      cells: rows.map((row) => value(row.opening, row.sourceLabel ?? 'Cierre del mes anterior.')), references: local?.openingReferences },
    { id: 'receipts', label: 'Ingresos previstos', unit: 'MM CLP · Recepciones', kind: 'editable',
      cells: rows.map((row) => {
        const key = row.year + '-' + row.month;
        return { kind: 'editable', props: { label: label('Ingresos previstos', row) + ' en MM CLP', min: 0, manual: receipts[key] !== undefined,
          value: receipts[key] ?? inputSuggestion(row.receipts),
          placeholder: prepared?.receiptSuggestion?.(key) != null ? 'Sugerido: ' + format(prepared.receiptSuggestion(key)!) : undefined,
          origin: row.receiptsOrigin + (prepared?.receiptSuggestion?.(key) != null
            ? ' Referencia disponible sin adoptar: ' + prepared.receiptSuggestion(key) + ' MM CLP.' : ''),
          exactValue: row.receipts,
          onChange: (raw) => onReceiptChange(key, raw) } };
      }), references: <>{local?.receiptReferences}{historicalRows('receipts', 'Ingresos de mercadería')}</> },
    { id: 'adjustments', label: 'Ajustes previstos', unit: local || prepared?.onAdjustmentChange ? 'MM CLP · Supuesto editable' : 'MM CLP · Calculado', kind: local || prepared?.onAdjustmentChange ? 'editable' : 'calculated',
      description: local || prepared?.onAdjustmentChange ? 'Ajuste de stock planificado explícitamente; admite importes positivos, negativos o cero.' : INVENTORY_ADJUSTMENT_FORMULA,
      cells: rows.map((row): MonthlyGridCell => {
        if (prepared?.onAdjustmentChange) {
          const key=row.year+'-'+row.month,raw=prepared.adjustmentValue?.(key);
          return {kind:'editable',props:{label:label('Ajustes previstos',row)+' en MM CLP',value:raw??inputSuggestion(row.adjustments),
            manual:raw!==undefined,exactValue:row.adjustments,origin:prepared.adjustmentOrigin?.(key)??INVENTORY_ADJUSTMENT_FORMULA,
            onChange:value=>prepared.onAdjustmentChange!(key,value)}};
        }
        if (!local) return value(row.adjustments, row.receiptEstimateMethod === HISTORICAL_MEAN_RECEIPT_METHOD && row.adjustments === 0
          ? 'Supuesto de planificación: ajuste futuro igual a cero. No es un ajuste observado ni una diferencia residual para completar ingresos.'
          : INVENTORY_ADJUSTMENT_FORMULA);
        const key = `${row.year}-${row.month}`;
        return { kind: 'editable', props: { label: label('Ajustes previstos', row) + ' en MM CLP',
          value: local.adjustments[key] ?? '', manual: local.adjustments[key] !== undefined, exactValue: row.adjustments,
          origin: 'Supuesto manual de ajuste; no se presume cero', onChange: raw => local.onAdjustmentChange(key, raw) } };
      }) },
    { id: 'cost', label: 'Salidas a costo', unit: 'Total · MM CLP', kind: local ? 'calculated' : 'editable', description: local
      ? 'Venta planificada × (1 - margen planificado / 100). Se requiere definir venta y margen.'
      : 'Base: -SUM(VENTA_COSTO) de Toolbox; sin REAL se usa el escenario de ventas del mes. Al editar la venta se conserva el margen y se recalcula el costo como Venta neta proyectada × (1 - Margen estimado / 100). Editar el costo directamente tiene prioridad hasta la siguiente edición de venta o margen.',
      disclosure: local && !businessNames.length ? undefined : { expanded: showCostDetails, onToggle: () => setShowCostDetails(current => !current), label: 'Desplegar detalle de Salidas a costo por NEGOCIO_DETALLE' },
      breakdown: showCostDetails ? [...businessRows('cost'), ...(local?.businessReferences?.cost ?? [])] : undefined,
      breakdownNote: local ? 'Costo calculado por negocio con la misma regla de venta y margen. El total requiere todos los negocios; no se convierte una suma parcial en costo total.' : businessStatus.loading ? 'Cargando detalle de salidas a costo por negocio...'
        : businessStatus.error ? <span role="alert">No se pudo cargar el detalle por negocio: {businessStatus.error}{' '}
          <button type="button" className={styles.targetButton} onClick={businessStatus.retry}>Reintentar detalle</button></span>
        : businessNames.length === 0 ? 'Sin detalle por negocio disponible para estos filtros y escenarios.'
        : 'El total mensual suma las salidas a costo de los negocios. Editar un costo recalcula el margen del negocio y del total, además del stock y los Días Financieros. Restaurar mes recupera la base.',
      cells: rows.map((row): MonthlyGridCell => {
        if (local) return value(row.cost, row.costOrigin ?? 'Venta × (1 - margen / 100)');
        const key = `${row.year}-${row.month}`;
        return { kind: 'editable', props: { disabled: Boolean(prepared && !canEditCollectionTotal(businessFigures(key), 'cost')), label: label('Salidas a costo', row) + ' en MM CLP', min: monthlyCosts[key] !== undefined || row.cost === null || row.cost >= 0 ? 0 : undefined,
          manual: monthlyCosts[key] !== undefined, value: monthlyCosts[key] ?? row.cost ?? '', exactValue: row.cost,
          origin: row.costOrigin ?? 'Venta × (1 - margen / 100).', onChange: raw => onCostChange(key, raw),
          onRestore: !props.businessMonths[key] && monthlyCosts[key] !== undefined ? () => onResetCost(key) : undefined,
          restoreLabel: label('Restaurar salidas a costo sugeridas', row) } };
      }), references: historicalRows('cost', 'Salidas a costo') },
    { id: 'closing', label: 'Stock final proyectado', unit: 'MM CLP · Cierre', kind: 'calculated', emphasis: 'closing',
      cells: rows.map((row) => value(row.closing, (local || prepared) && row.missing.length > 0 ? 'Pendiente: ' + row.missing.join(', ') : 'Saldo mensual.', {
        negative: row.closing !== null && row.closing < 0,
        warning: [row.closing !== null && row.closing < 0 ? 'Stock negativo' : '', !(local || prepared) && row.missing.length > 0 ? 'Pendiente: ' + row.missing.join(', ') : ''].filter(Boolean).join(' · '),
      })), references: historicalRows('closing', 'Stock final') },
  ];

  // Historical and unavailable calendar months must not expose edits ignored by the engine.
  for (const gridRow of gridRows) {
    gridRow.cells = gridRow.cells.map((cell, index) => {
      const row = rows[index];
      if (!row.readOnly) return cell;
      if (gridRow.id === 'adjustments') return cell;
      const provenance = row.sourceLabel ?? 'Solo lectura';
      if (gridRow.id === 'variation') {
        const reference = variationReferenceFor(row.month);
        return value(variationFromSales(reference?.value, row.sales), `((Venta neta ${year} / venta neta ${year - 1}) - 1) × 100. ${provenance}`, {
          unit: 'percent', emptyLabel: reference?.value === 0 ? 'No calculable' : 'Pendiente',
        });
      }
      const field = gridRow.id as 'sales' | 'margin' | 'opening' | 'receipts' | 'adjustments' | 'cost' | 'closing';
      const origin = field === 'sales' ? row.salesOrigin : field === 'receipts' ? row.receiptsOrigin : field === 'cost' ? row.costOrigin ?? provenance : field === 'margin' ? row.marginOrigin ?? provenance : provenance;
      return value(row[field], origin, { unit: field === 'margin' ? 'margin' : 'money' });
    });
  }

  const series = (field: 'sales' | 'cost' | 'receipts' | 'adjustments' | 'opening' | 'closing'): SemesterSeries => rows.map((row) => ({ month: row.month, value: row[field] }));
  const semesterRows = gridRows.map((gridRow) => {
    let semester: SemesterRule | undefined;
    if (gridRow.id === 'margin') semester = { rule: 'margin', sales: series('sales'), cost: series('cost') };
    else if (gridRow.id === 'variation') semester = { rule: 'variation', sales: series('sales'), reference: rows.map((row) => {
      return { month: row.month, value: variationReferenceFor(row.month)?.value };
    }) };
    else if (gridRow.id === 'opening' || gridRow.id === 'closing') semester = { rule: gridRow.id, values: series(gridRow.id) };
    else if (gridRow.id === 'sales' || gridRow.id === 'cost' || gridRow.id === 'receipts' || gridRow.id === 'adjustments') semester = { rule: 'sum', values: series(gridRow.id) };
    return { ...gridRow, semester };
  });
  const financialDays = (month: number) => calculatePlanningFinancialDays(rows, year, month);
  const financialDaysRow: MonthlyGridRow = {
    id: 'financial-days', label: 'Días Financieros', unit: 'Días · Acumulado enero–mes', kind: 'calculated',
    description: PLANNING_FINANCIAL_DAYS_FORMULA,
    cells: rows.map(row => planningFinancialDaysCell(financialDays(row.month), `financial-days-${year}-${row.month}`)),
    periodCells: planningFinancialPeriodCells(financialDays),
  };
  const ratioInputs = { scope: props.historicalRatioScope, rows, history, commercial: props.salesSourceResponse, budget,
    accounting: props.historicalAccountingMargin, accountingError: props.historicalAccountingError };
  const historicalRatios = !reconstruction && !local && !prepared ? generalHistoricalRatios(ratioInputs) : null;
  const coverage = historicalRatios ? generalCoverageDays(ratioInputs,historicalRatios) : null;
  const gmroi = historicalRatios ? (runtime?.identity.model === 'hybrid'
    ? generalProjectedGmroi(ratioInputs, historicalRatios, coverage, 'hybrid')
    : generalProjectedGmroi(ratioInputs, historicalRatios, coverage)) : null;
  const ratioCell = (id: string, month: number): MonthlyValueCell | null => {
    const indicator = id === 'coverage-days' ? coverage?.find(r=>r.month===month)?.indicator : gmroi?.find(r => r.month === month)?.indicator;
    if (!indicator) return null;
    return { kind: 'value', context: 'segment', value: indicator.value, unit: id === 'coverage-days' ? 'days' : 'ratio',
      ...(id === 'coverage-days' ? { dayDecimals: 0 as const } : {}),
      emptyLabel: indicator.status === 'not-calculable' ? 'No calculable' : 'Pendiente', provenance: indicator.description,
      availability: indicator.status === 'available' ? 'calculated' : 'not-calculable', focusable: true,
      negative: indicator.value !== null && indicator.value < 0 };
  };
  const additionalIndicators: MonthlyGridRow[] = [
    { id: 'coverage-days', label: 'Días Cobertura', days: true },
    { id: 'gmroi', label: 'GMROI', days: false },
  ].map(indicator => {
    const pending = value(null, `${indicator.label}: fórmula pendiente de definición.`, {
      ...(indicator.days ? { unit: 'days' as const } : {}), emptyLabel: 'Pendiente',
    });
    return { id: indicator.id, label: indicator.label, unit: historicalRatios ? indicator.days ? 'Días · 12 meses siguientes · Provisional' : 'Veces · Anualizado enero–mes' : indicator.days ? 'Días' : 'Indicador', kind: 'calculated',
      description: historicalRatios ? indicator.days ? PLANNING_COVERAGE_DAYS_FORMULA : PLANNING_GMROI_FORMULA : 'Fórmula pendiente de definición.',
      cells: rows.map(row => ratioCell(indicator.id, row.month) ?? pending),
      periodCells: indicator.days || gmroi ? { 1: ratioCell(indicator.id,6) ?? pending, 2: ratioCell(indicator.id,12) ?? pending, year: ratioCell(indicator.id,12) ?? pending }
        : { 1: ratioCell(indicator.id, 6) ?? pending, 2: pending, year: pending } };
  });

  const standardRows = [...semesterRows, financialDaysRow, ...additionalIndicators];
  const accountingRow = year === 2026 && props.historicalRatioScope?.year === 2026 && !reconstruction && !local && !prepared
    ? generalAccountingMarginRow(ratioInputs) : null;
  if (accountingRow) standardRows.splice(standardRows.findIndex(row => row.id === 'margin') + 1, 0, accountingRow);
  const displayedRows = reconstruction ? adaptSegmentPlanningRows(standardRows, reconstruction) : standardRows;

  const annualSummary = props.financialSummaryBinding && year === 2026 && !reconstruction && !local && !prepared
    ? generalSummary(props.financialSummaryBinding, displayedRows, periodValueCell) : null;
  const originalRead=experimental&&entry?runtime!.registry.rememberGeneral(entry,retainedHybrid&&entry.general?entry.general.rows:displayedRows,retainedHybrid&&entry.general?entry.general.summary:annualSummary,!!runtime?.editing):null;
  const sharedRows=originalRead?.rows??(experimental?readOnlyPlanningRows(displayedRows):displayedRows);
  const sharedSummary=originalRead?.summary??annualSummary;
  const scopeEditor=usePlanningScopeEditor(entry,{brand:props.historicalRatioScope?.brand??'',className:props.historicalRatioScope?.className??'',year,
    collection:GTC_ALL,gender:GTC_ALL,type:GTC_ALL},sharedRows,experimental&&canEdit,
    month=>variationReferenceFor(month)?.value??null);
  const royaltyRows=runtime?.identity.model==='hybrid'&&props.historicalRatioScope&&!reconstruction&&!local&&!prepared
    ?withHybridGeneralRoyalty({identity:runtime.identity,scope:{kind:'general'},context:props.historicalRatioScope,rows:scopeEditor.rows,
      snapshot:entry?.saved?entry.session.hybridRoyalty??null:undefined,royalty:props.hybridRoyalty??null,error:props.hybridRoyaltyError,commercial:props.salesSourceResponse,expectedToolboxVersion:entry?.session.original.identity.revisions.toolbox})
    :scopeEditor.rows;
  const scenarioState=annualSummary?planningSheetState({summary:sharedSummary!,readOnly:experimental&&!scopeEditor.actions,
    provisional:rows.some(row=>!row.readOnly&&(row.phase==='projection'||row.phase==='bridge'))}):null;
  const monthProvenance = generalMonthProvenance({scope:props.historicalRatioScope, rows, history, commercial:props.salesSourceResponse});
  const compact = year === 2026 || year === 2027;
  const summaryCards = (<div hidden={Boolean(reconstruction)} style={{ display: reconstruction ? 'none' : 'contents' }}>
    <section aria-label={`Resumen de planificacion ${year}`} className={styles.kpiGrid}>
      {kpis.map((kpi) => <div key={kpi.label} className={styles.kpi}>
        <span className={styles.kpiLabel}>{kpi.label}</span>
        <strong>{kpi.unit === '%' && kpi.value !== null ? formatPlanningMargin(kpi.value) : format(kpi.value)} {kpi.value !== null && <small>{kpi.unit}</small>}</strong>
        <span className={styles.kpiDetail}>{kpi.value === null ? 'Información insuficiente' : kpi.detail ?? `Simulación ${year}`}</span>
      </div>)}
    </section>

    {local?.references}
    </div>);
  if(runtime?.editing&&year!==2026)return <div className={styles.emptyState} role="status">La edición experimental compartida está disponible solo para 2026. Regresa a ese año para continuar con el escenario aplicado.</div>;
  if(experimental&&!entry)return <div className={styles.emptyState} role="status">{runtime?.active.error
    ?'Escenario experimental no disponible: '+runtime.active.error:'Preparando el escenario financiero compartido compatible…'}</div>;
  return <div data-scenario-key={entry?.key} data-scenario-version={entry?.session.applied.commercial.version} data-scenario-applied-version={entry?.session.applied.version} className={styles.panelStack + (annualSummary ? ' ' + headerStyles.stack : '')}>
    {!compact && summaryCards}
    {annualSummary && <PlanningSheetNavigation>{props.navigation}</PlanningSheetNavigation>}
    {annualSummary && <PlanningFinancialSummary summary={sharedSummary!} />}
    <MonthlyPlanningGrid mode="class" year={year} compact={compact} readOnlyScenario={experimental&&!scopeEditor.actions} actions={scopeEditor.actions} readOnlyLabel={experimental?PLANNING_SCENARIO_READ_NOTICE:undefined}
      scenarioHeader={annualSummary && scenarioState ? {summary:scenarioState.text,information:<>{props.scenarioInformation}
        <p>Identificación mensual: {rows.map(row=>MONTHS[row.month-1]+': '+(monthProvenance.get(row.month)?.label??'Procedencia pendiente')).join(' · ')}.</p>
        {props.salesSourceResponse && <p>Fuente comercial: {props.salesSourceResponse.table}. Escenario: {props.salesScenario}.</p>}
        {rows.some(row=>row.receiptEstimateMethod) && <p>Ingresos estimados: {[...new Set(rows.filter(row=>row.receiptEstimateMethod).map(row=>row.receiptsOrigin))].join(' · ')}</p>}
        <p>Revisión de las fuentes: {props.financialSummaryBinding?.revision??'No publicada'}. Los motivos y universos originales permanecen disponibles en la procedencia de los indicadores y las celdas.</p>
      </>} : undefined}
      appearance={year === 2026 && props.historicalRatioScope?.year === 2026 && !reconstruction && !local && !prepared ? 'patricio-2026' : undefined} navigation={annualSummary ? undefined : props.navigation}
      heading={compact ? 'Planificación financiera estimada — '+year : undefined}
      context={compact ? reconstruction?.controls ?? props.planningSummary : undefined} localPlan={Boolean(local)} rows={royaltyRows}
      footnote={reconstruction ? 'Escenario estimado local: no modifica el plan agregado. Cierres y Días Financieros se calculan solo con componentes completos del escenario. Los ajustes modelados no son movimientos físicos; diferencias y supuestos en los detalles.' : undefined}
      months={reconstruction ? Array.from({ length: 12 }, (_, i) => ({ month: i + 1, edited:reconstruction.editedMonths.includes(i+1) })) : rows.map((row) => ({ month: row.month, provenance: monthProvenance.get(row.month), edited: props.editedBusinessMonths.includes(row.year + '-' + row.month)
        || [monthlySales, monthlyMargins, monthlyCosts, receipts, local?.adjustments ?? {}].some((values) => values[row.year + '-' + row.month] !== undefined) }))}
      regionLabel={reconstruction ? 'Hoja mensual de planificación ' + year : 'Hoja mensual editable ' + year}
      canRestoreMonth={experimental?month=>(runtime?.selectedModel!=='hybrid'||canEdit)&&[11,12].includes(month):undefined}
      onRestoreMonth={(month) => { if(experimental){void scopeEditor.restoreMonth?.(month);return;} if(reconstruction){reconstruction.onRestoreMonth(month);return;} const key = year + '-' + month; onResetMonth(key); forgetDraft(key); }}
      comparisons={reconstruction?.comparisons ?? { availableYears, selectedYears: visibleYears, onYearsChange: onComparisonYearsChange,
        toolbox: { enabled: Boolean(budget && budget.availability !== 'missing'), visible: showToolboxReference, onChange: onToolboxReferenceChange },
        toolboxMargin: { enabled: Boolean(budget && budget.availability !== 'missing'), visible: showToolboxMarginReference, onChange: onToolboxMarginReferenceChange },
      }} />

    {props.planningTools}
    {compact && !annualSummary && summaryCards}
    {reconstruction?.details}
    {reconstruction?.advanced}
    <div hidden={Boolean(reconstruction)} style={{ display: reconstruction ? 'none' : 'contents' }}>
    <details className={styles.projectionReferences}>
      <summary>Procedencia de los supuestos · Solo lectura</summary>
      {local ? <p>Supuestos locales de la selección detallada en MM CLP. Ventas y márgenes manuales o adoptados explícitamente desde históricos, sin crecimiento. Sin apertura automática de inventario, ingresos ni planes agregados. Los datos vacíos permanecen pendientes.</p> : <p>Referencias históricas del motor, independientes de los años visibles en la hoja. Pueden incluir fallback de ventas y meses incompletos.
        {usesToolbox && ' En 2027, la venta sugerida utiliza Toolbox; estos históricos permanecen como comparación. Los ingresos conservan su referencia histórica.'}</p>}
      <dl className={styles.planProvenance}>{rows.map((row) => {
        const sale = referenceFor(row.month);
        const receipt = context.receiptReferences[row.month];
        return <div key={row.month}><dt>{MONTHS[row.month - 1]} {year}</dt>
          <dd>Venta: {sale ? `${MONTHS[row.month - 1]} ${sale.year} · ${format(sale.sales)} MM CLP` : 'Sin referencia histórica'}.</dd>
          <dd>Costo / stock de esa referencia: {format(sale?.cost)} / {format(sale?.closing)} MM CLP.</dd>
          <dd>Ingresos: {receipt ? `${MONTHS[row.month - 1]} ${receipt.year} · ${new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 }).format(receipt.value)} MM CLP` : 'Sin referencia histórica'}.</dd>
          <dd>Escenario: venta {local?.plannedOrigin?.(row.month, 'sales') ?? row.salesOrigin}; ingresos {row.receiptsOrigin}. Margen: {local?.plannedOrigin?.(row.month, 'margin') ?? row.marginOrigin ?? 'del supuesto general'}.</dd>
        </div>;
      })}</dl>
    </details>

    <PlanningCharts rows={experimental?planningRuntimeChartMonths(rows,scopeEditor.rows):rows} year={year} />
    </div>
  </div>;
}
