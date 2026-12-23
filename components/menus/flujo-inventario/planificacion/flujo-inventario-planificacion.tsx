'use client';

import { useEffect, useState } from 'react';
import type { RefObject } from 'react';
import { LoaderCircle, Save } from 'lucide-react';
import type { AnnualInventoryPlan, AnnualPlanMonth } from '@/lib/menus/flujo-inventario/compartido/inventory-annual-plan';
import type { AccountingMarginResponse } from '@/lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import { accountingMarginPeriod } from '@/lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import { accountingMarginRow } from './accounting-margin-row';
import { validateBusinessPlan } from '@/lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import type { BusinessField, BusinessMonthPlans, BusinessPlanEntry } from '@/lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import type { InventoryBudget, SalesSource } from '@/lib/menus/flujo-inventario/compartido/inventory-budget';
import type { InventoryMonth } from '../compartido/demo-data';
import { MONTHS } from '../compartido/demo-data';
import { formatPlanningMargin, formatPlanningMoney } from '../compartido/planning-number-format';
import { calculatePlanningFinancialDays, calculatePlanningReceiptsFromFinancialDays, planningFinancialDaysCell, planningFinancialPeriodCells, PLANNING_FINANCIAL_DAYS_FORMULA, PLANNING_FINANCIAL_DAYS_RECEIPTS_FORMULA } from '../compartido/planning-financial-days';
import { calculatePlanningCoverageDays, planningCoverageDaysCell, planningCoveragePeriodCells, PLANNING_COVERAGE_DAYS_FORMULA } from '../compartido/planning-coverage-days';
import { calculatePlanningGmroi, planningGmroiCell, planningGmroiPeriodCells, PLANNING_GMROI_FORMULA } from '../compartido/planning-gmroi';
import { availableComparisonYears, historicalComparison, salesFromVariation, summarizePlan, variationFromSales } from '../compartido/planning-model';
import type { SemesterRule, SemesterSeries } from '../compartido/semester-totals';
import { MonthlyPlanningGrid } from './monthly-planning-grid';
import type { MonthlyGridCell, MonthlyGridRow, MonthlyReferenceRow, MonthlyValueCell } from './monthly-planning-grid';
import { PlanningDaysHistoryRows, PlanningHistoryRows } from './planning-history-rows';
import { ToolboxReferenceRow } from './toolbox-reference-row';
import { MonthlySheetBudgetRow } from './monthly-sheet-budget-row';
import { monthlySheetComparison } from '../compartido/monthly-sheet-commercial-data';
import type { MonthlySheetCommercialData } from '../compartido/monthly-sheet-commercial-data';
import type { ProjectionContext, ScenarioMonth } from '../compartido/projection-model';
import type { CalendarScenarioMonth } from '../compartido/scenario-year';
import type { SourcedSalesValues, ToolboxSalesResponse, SalesMarginBases } from '@/lib/menus/flujo-inventario/compartido/flujo-inventario-sales';
import { planningBusinessBreakdown, historicalToolboxSales, historicalToolboxCosts } from '@/lib/menus/flujo-inventario/compartido/flujo-inventario-sales';
import { previousYearSalesReference, scenarioYearMonths } from '../compartido/scenario-year';
import { INVENTORY_ADJUSTMENT_FORMULA } from '../compartido/projection-model';
import { useSalesBusinessDetails } from './use-sales-business-details';
import { planningActualOrigin } from '../compartido/planning-actuals';
import styles from '../compartido/flujo-inventario.module.css';
import { MonthlyPlanSaveStatus } from './monthly-plan-save-status';
import { MonthlyPlanVersions } from './monthly-plan-versions';
import type { AnnualPlanVersion, AnnualPlanVersionMonth } from '@/lib/menus/flujo-inventario/compartido/inventory-annual-plan-version';
import { accountingMarginPercent } from '@/lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import { useMonthlyPlanVersionSelection } from './use-monthly-plan-version-selection';
import type { MonthlyPlanVersionSelection } from './use-monthly-plan-version-selection';
import { MonthlyPlanVersionBrowser } from './monthly-plan-version-browser';
import { monthlyPlanVersionGrid, versionAccountingSource } from './monthly-plan-version-grid';
import { royaltyRow } from './royalty-row';
import { showRoyalty } from '@/lib/menus/flujo-inventario/planificacion/royalty-visibility';
import { RoyaltyHistoryRow } from './royalty-history-rows';
import { AccountingMarginHistoryRow } from './accounting-margin-history-row';
import { receiptCollectionRows } from '../compartido/receipt-collection-rows';
import { receiptCollectionSnapshot } from './receipt-collection-snapshot';
import { collectionDraftKey, collectionMonthTotal } from './receipt-collection-editing';
import type { CollectionDrafts } from './receipt-collection-editing';
import type { InventoryReceiptsResponse } from '@/lib/menus/flujo-inventario/compartido/inventory-receipts';

interface PlanningSheetProps {
  readOnly?: boolean;
  saveRequestRef?: RefObject<(() => Promise<boolean>) | null>;
  onInvalidDraftChange?: (invalid: boolean) => void;
  onRestoreVersion?: (version: AnnualPlanVersion) => void;
  restoredMonths?: AnnualPlanMonth[];
  receiptCollections?: InventoryReceiptsResponse | null;
  receiptCollectionReference?: InventoryReceiptsResponse | null;
  receiptCollectionDrafts?: CollectionDrafts;
  onReceiptCollectionChange?: (month: number, collection: string | null, value: string) => void;
  receiptCollectionsLoading?: boolean;
  receiptCollectionsError?: string | null;
  versionScope?: { brand: string; className: string };
  versions?: MonthlyPlanVersionSelection;
  variationReferences?: SourcedSalesValues;
  commercialData?: MonthlySheetCommercialData;
  accountingMargin?: AccountingMarginResponse | null;
  royalty?: AccountingMarginResponse | null;
  comparisonSavedMonths?: AnnualPlanMonth[];
  royaltyRequired?: boolean;
  savedRoyalties?: Record<string, number | null>;
  royaltyOverrides?: Record<string, string>;
  royaltyDrafts?: Record<string, string>;
  royaltyEditable?: boolean;
  onRoyaltyChange?: (key: string, value: string) => void;
  businessMonths: BusinessMonthPlans;
  editedBusinessMonths: string[];
  onBusinessChange: (key: string, name: string | null, field: BusinessField, raw: string, entries: BusinessPlanEntry[]) => void;
  persistence?: {
    plan: AnnualInventoryPlan | null; pristine: boolean; dirty: boolean; saving: boolean; error: string | null;
    confirmation?: AnnualInventoryPlan | null;
    onReload?: () => void;
    onSave: (months: AnnualPlanMonth[]) => Promise<boolean>;
  };
  sourcedSales?: SourcedSalesValues;
  sourcedCosts?: SourcedSalesValues;
  sourcedMargins?: SourcedSalesValues;
  sourcedReceipts?: SourcedSalesValues;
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

export function VersionedPlanificacionFlujoInventario(props: PlanningSheetProps) {
  const versions = useMonthlyPlanVersionSelection(props.versionScope, props.year);
  return <PlanificacionFlujoInventario {...props} versions={versions} />;
}

export function PlanificacionFlujoInventario(props: PlanningSheetProps) {
  const { persistence } = props;
  const selectedVersion = props.versions?.version ?? null;
  const viewingVersion = Boolean(props.versions?.selectedId);
  const [validationError, setValidationError] = useState<string | null>(null);
  const { year, rows, scenarioMonths, history, monthlySales, monthlyMargins, monthlyCosts, salesMarginBases, receipts,
    comparisonYears, onComparisonYearsChange, budget, showToolboxReference, onToolboxReferenceChange,
    showToolboxMarginReference, onToolboxMarginReferenceChange,
    onSalesChange, onMarginChange, onResetMargin, onCostChange, onResetCost, onReceiptChange, onResetMonth } = props;
  const [variationDrafts, setVariationDrafts] = useState<Record<string, string>>({});
  const [financialDaysDrafts, setFinancialDaysDrafts] = useState<Record<string, string>>({});
  const [showBusinessDetails, setShowBusinessDetails] = useState(false);
  const [showMarginDetails, setShowMarginDetails] = useState(false);
  const [showCostDetails, setShowCostDetails] = useState(false);
  const [showReceiptCollections, setShowReceiptCollections] = useState(false);
  const businessDetails = useSalesBusinessDetails(showBusinessDetails || showMarginDetails || showCostDetails, props.salesSourceResponse, props.salesScenario);
  const editedSalesRows = rows.filter(row => !row.readOnly && (persistence?.plan || monthlySales[`${row.year}-${row.month}`] !== undefined));
  const { sales: adjustedBusinessDetails, margins: marginDetails, costs: costDetails } = planningBusinessBreakdown(businessDetails.rows, businessDetails.costs, {
    salesTotals: Object.fromEntries(editedSalesRows.map(row => [`${row.year}-${row.month}`, row.sales])),
    salesCosts: Object.fromEntries(editedSalesRows.map(row => [`${row.year}-${row.month}`, row.cost])),
    marginTotals: Object.fromEntries(rows.filter(row => !row.readOnly
      && (monthlyMargins[`${row.year}-${row.month}`] !== undefined || row.marginOrigin?.includes('manual general')))
      .map(row => [`${row.year}-${row.month}`, row.margin])),
    costTotals: Object.fromEntries(rows.filter(row => !row.readOnly && (persistence?.plan || monthlyCosts[`${row.year}-${row.month}`] !== undefined))
      .map(row => [`${row.year}-${row.month}`, row.cost])), marginBases: salesMarginBases,
  });
  const businessNames = [...new Set([
    ...adjustedBusinessDetails.map(detail => detail.businessDetail),
    ...Object.entries(props.businessMonths).filter(([key]) => key.startsWith(year + '-')).flatMap(([, entries]) => entries.map(entry => entry.name)),
  ])].sort((a, b) => (a ?? 'Sin negocio informado').localeCompare(b ?? 'Sin negocio informado', 'es-CL'));
  const businessFigures = (key: string): BusinessPlanEntry[] => businessNames.map(name => {
    const actual = rows.some(row => `${row.year}-${row.month}` === key && row.actual);
    const saved = props.businessMonths[key];
    if (saved && !actual) return saved.find(entry => entry.name === name) ?? { name, sales: 0, cost: 0, margin: null };
    const fromSource = (details: typeof adjustedBusinessDetails) => {
      const detail = details.find(detail => detail.businessDetail === name);
      return detail ? detail.months[key]?.value ?? null
        : details.length && details.every(item => typeof item.months[key]?.value === 'number' && Number.isFinite(item.months[key].value)) ? 0 : null;
    };
    const sales = fromSource(actual ? businessDetails.rows : adjustedBusinessDetails);
    const cost = fromSource(actual ? businessDetails.costs : costDetails);
    return { name, sales, cost,
      margin: actual ? sales !== null && sales !== 0 && cost !== null ? (sales - cost) / sales * 100 : null
        : marginDetails.find(detail => detail.businessDetail === name)?.months[key]?.value ?? null };
  });
  const displayedMonths = viewingVersion ? selectedVersion?.months ?? [] : rows;
  const summary = summarizePlan(displayedMonths, year);
  const annualAccountingMargin = accountingMarginPeriod(selectedVersion ? versionAccountingSource(selectedVersion) : viewingVersion ? null : props.accountingMargin, year,
    displayedMonths.filter(row => row.year === year).map(row => ({ month: row.month, value: row.sales })));
  const availableYears = availableComparisonYears(history, scenarioMonths, year);
  const visibleYears = availableYears.filter((historicalYear) => comparisonYears.includes(historicalYear));
  const historicalRows = (indicator: 'sales' | 'margin' | 'receipts' | 'cost' | 'closing' | 'days', concept: string) => (
    <PlanningHistoryRows years={visibleYears} months={rows.map((row) => row.month)} history={history} indicator={indicator} label={concept}
      comparison={(historicalYear, month, kind) => {
        if (props.commercialData && (kind === 'sales' || kind === 'margin' || kind === 'cost')
          && (historicalYear === year - 1 || historicalYear === year - 2)) return monthlySheetComparison(props.commercialData, historicalYear, month, kind);
        if (kind === 'receipts' && historicalYear < 2026) {
          const report = props.sourcedReceipts?.[`${historicalYear}-${month}`];
          if (report?.origin.includes('REPORTE_ACUMULATIVO_E')) return { value: report.value, comparable: true, reason: report.origin };
        }
        if (historicalYear >= 2026 && kind !== 'days') {
          const point = scenarioYearMonths(scenarioMonths, history, historicalYear, props.sourcedSales, props.sourcedCosts, props.sourcedMargins, props.sourcedReceipts)
            .find(row => row.month === month);
          const amount = point?.[kind];
          const origin = kind === 'sales' ? point?.salesOrigin : kind === 'cost' ? point?.costOrigin : kind === 'margin' ? point?.marginOrigin : undefined;
          return { value: typeof amount === 'number' && Number.isFinite(amount) ? amount : null, comparable: true,
            reason: `Hoja mensual ${historicalYear}, mes ${month}. ${origin ?? point?.sourceLabel ?? 'Plan de referencia'}; incluye el plan guardado y las fuentes mensuales. Solo lectura.` };
        }
        return (kind === 'sales' || kind === 'cost') && (historicalYear === 2024 || historicalYear === 2025)
          ? kind === 'cost' ? historicalToolboxCosts(props.sourcedCosts, historicalYear, month) : historicalToolboxSales(props.sourcedSales, historicalYear, month)
          : historicalComparison(history, historicalYear, month, kind);
      }} />
  );
  const variationReferenceFor = (month: number) => {
    const consolidated = props.variationReferences?.[`${year}-${month}`];
    if (consolidated) return consolidated.value === null ? null : { year: year - 1, month, value: consolidated.value, origin: consolidated.origin };
    const stored = (props.restoredMonths ?? persistence?.plan?.months)?.find(row => row.month === month);
    return stored ? stored.previousYearSales === null ? null : { year: year - 1, month, value: stored.previousYearSales, origin: 'Referencia del plan guardado en BigQuery' }
      : previousYearSalesReference(scenarioMonths, history, year, month, props.sourcedSales);
  };
  const forgetDraft = (key: string) => setVariationDrafts((current) => {
    const next = { ...current }; delete next[key]; return next;
  });
  const forgetFinancialDaysDraft = (key: string) => setFinancialDaysDrafts(current => {
    const next = { ...current }; delete next[key]; return next;
  });
  const financialDaysErrors = rows.flatMap(row => {
    const raw = financialDaysDrafts[`${row.year}-${row.month}`];
    if (row.readOnly || raw === undefined || raw.trim() === '') return [];
    const result = calculatePlanningReceiptsFromFinancialDays(rows, year, row.month, Number(raw));
    return result.error ? [`${MONTHS[row.month - 1]} ${year}: ${result.error}`] : [];
  });
  useEffect(() => { props.onInvalidDraftChange?.(financialDaysErrors.length > 0); }, [financialDaysErrors.length, props.onInvalidDraftChange]);
  const label = (concept: string, row: ScenarioMonth) => `${concept} ${MONTHS[row.month - 1]} ${row.year}`;
  const kpis = [
    { label: 'Venta proyectada del año', value: summary.sales, unit: 'MM CLP' },
    { label: 'Margen contable del año', value: annualAccountingMargin.value, unit: '%',
      detail: `Importe contable / venta · ${annualAccountingMargin.count}/12 meses disponibles` },
    { label: 'Ingresos previstos del año', value: summary.receipts, unit: 'MM CLP' },
    { label: 'Stock final de diciembre', value: summary.closing, unit: 'MM CLP' },
  ];

  const value = (amount: number | null | undefined, provenance: string, extra: Partial<MonthlyValueCell> = {}): MonthlyValueCell =>
    ({ kind: 'value', value: amount, provenance, ...extra });
  const businessRows = (field: BusinessField): MonthlyReferenceRow[] => businessNames.map(name => {
    const concept = field === 'sales' ? 'Venta neta' : field === 'cost' ? 'Salidas a costo' : 'Margen';
    const series = (column: 'sales' | 'cost') => rows.map(row => ({ month: row.month,
      value: businessFigures(`${row.year}-${row.month}`).find(entry => entry.name === name)![column] }));
    return { id: JSON.stringify([field + '-business', name]), label: name ?? 'Sin negocio informado', hierarchy: true,
      description: props.readOnly ? `${concept} por negocio · Solo lectura.` : `${concept} por negocio. Editar un mes actualiza el total mensual y los saldos posteriores.`,
      note: props.readOnly ? 'Solo lectura' : 'Editable por mes', months: rows.map(row => row.month),
      attributes: { 'data-business-detail': name ?? '__MISSING__', 'data-business-indicator': field },
      cells: rows.map((row): MonthlyGridCell => {
        const key = `${row.year}-${row.month}`;
        const entries = businessFigures(key), entry = entries.find(item => item.name === name)!;
        const details = field === 'sales' ? adjustedBusinessDetails : field === 'cost' ? costDetails : marginDetails;
        const source = details.find(detail => detail.businessDetail === name)?.months[key];
        const origin = props.businessMonths[key] ? 'Plan por negocio · Incluido en el total mensual'
          : source?.origin ?? 'Detalle de Toolbox · ' + (name ?? 'Sin negocio informado');
        const marginSource = field === 'margin' ? marginDetails.find(detail => detail.businessDetail === name) : undefined;
        const bothReal = field !== 'margin' || (planningActualOrigin(entry.sales, marginSource?.sales[key]?.origin ?? '') === 'REAL'
          && planningActualOrigin(entry.cost, marginSource?.cost[key]?.origin ?? '') === 'REAL');
        const originData = bothReal ? planningActualOrigin(entry[field], origin, entry.drafts?.[field] !== undefined) : undefined;
        if (props.readOnly || row.readOnly || row.actual) return value(entry[field], origin + ' · Solo lectura', { unit: field === 'margin' ? 'margin' : 'money', originData });
        const derivedOutsideRange = entry.drafts?.[field] === undefined && entry[field] !== null
          && (entry[field]! < 0 || (field === 'margin' && entry[field]! > 100));
        return { kind: 'editable', props: { label: `${concept} ${name ?? 'Sin negocio informado'} ${MONTHS[row.month - 1]} ${year}`,
          unit: field === 'margin' ? 'margin' : 'money', min: derivedOutsideRange ? undefined : 0,
          max: field === 'margin' && !derivedOutsideRange ? 100 : undefined,
          manual: entry.drafts?.[field] !== undefined, value: entry.drafts?.[field] ?? entry[field] ?? '',
          exactValue: field === 'margin' ? undefined : entry[field], origin, originData,
          onChange: raw => props.onBusinessChange(key, name, field, raw, entries) } };
      }),
      semester: field === 'margin' ? { rule: 'margin', sales: series('sales'), cost: series('cost') }
        : { rule: 'sum', values: series(field) },
    };
  });
  const gridRows: MonthlyGridRow[] = [
    { id: 'sales', label: 'Venta neta proyectada', unit: 'Total · MM CLP', kind: 'editable', groupStart: 'commercial', emphasis: 'sales',
      disclosure: { expanded: showBusinessDetails, onToggle: () => setShowBusinessDetails(current => !current), label: 'Desplegar detalle de Venta neta proyectada por NEGOCIO_DETALLE' },
      breakdown: showBusinessDetails ? businessRows('sales') : undefined,
      breakdownNote: businessDetails.loading ? 'Cargando detalle por negocio...'
        : businessDetails.error ? <span role="alert">No se pudo cargar el detalle por negocio: {businessDetails.error}{' '}
          <button type="button" className={styles.targetButton} onClick={businessDetails.retry}>Reintentar detalle</button></span>
        : businessNames.length === 0 ? 'Sin detalle por negocio disponible para estos filtros y escenarios.'
        : props.readOnly ? 'Detalle de ventas por negocio de solo lectura. El total mensual suma sus ventas.'
        : 'Puedes editar cada negocio: el total mensual suma sus ventas. Editar una venta conserva el margen de ese negocio y recalcula su costo. Editar el total distribuye la venta proporcionalmente; Restaurar mes recupera la base.',
      cells: rows.map((row) => {
        const key = row.year + '-' + row.month;
        return { kind: 'editable', props: { label: label('Venta neta', row) + ' en MM CLP', min: monthlySales[key] !== undefined || row.sales === null || row.sales >= 0 ? 0 : undefined, manual: monthlySales[key] !== undefined,
          value: monthlySales[key] ?? row.sales ?? '', origin: monthlySales[key] !== undefined ? 'Manual mensual'
            : row.salesOrigin.startsWith('Plan guardado en BigQuery') ? row.salesOrigin : 'Sugerida: ' + row.salesOrigin,
          exactValue: row.sales, onChange: (raw) => { forgetDraft(key); onSalesChange(key, raw); } } };
      }), references: <>{showToolboxReference && (props.commercialData
        ? <MonthlySheetBudgetRow data={props.commercialData} months={rows.map(row => row.month)} />
        : <ToolboxReferenceRow budget={budget} months={rows.map((row) => row.month)} />)}{historicalRows('sales', 'Venta neta')}</> },
    { id: 'variation', label: 'Variación vs. referencia',
      unit: `% · Año anterior ${year - 1}`, kind: 'editable',
      description: '((Venta neta del año planificado / venta neta del mismo mes del año anterior) - 1) × 100.',
      cells: rows.map((row) => {
        const key = row.year + '-' + row.month;
        const reference = variationReferenceFor(row.month);
        const zeroBase = reference?.value === 0;
        const variation = variationFromSales(reference?.value, row.sales);
        const automaticNegative = monthlySales[key] === undefined && variationDrafts[key] === undefined && variation !== null && variation < -100;
        return { kind: 'editable', props: { unit: 'percent', label: label('Variacion de venta', row) + ' en porcentaje', min: automaticNegative ? undefined : -100,
          disabled: !reference || reference.value <= 0, manual: monthlySales[key] !== undefined,
          value: variationDrafts[key] ?? variation ?? '', placeholder: zeroBase ? '—' : reference ? 'Pendiente' : 'Sin referencia',
          origin: zeroBase ? 'La venta neta del año anterior es cero: variación 0 por criterio de Hoja mensual. Ingrese la venta por monto.' : !reference || row.sales === null
            ? 'Sin datos suficientes de venta o referencia: variación 0 por criterio de Hoja mensual. Ingrese la venta por monto.'
            : '((Venta neta ' + row.year + ' / venta neta ' + reference.year + ') - 1) × 100. Base ' + MONTHS[row.month - 1] + ' ' + reference.year + ': ' + format(reference.value)
              + ' MM CLP. Origen: ' + reference.origin,
          onBlur: () => forgetDraft(key), onChange: (raw) => {
            setVariationDrafts((current) => ({ ...current, [key]: raw }));
            const sales = salesFromVariation(reference?.value, raw.trim() === '' ? null : Number(raw));
            onSalesChange(key, sales === null ? '' : String(sales));
          } } };
      }) },
    { id: 'margin', label: 'Margen estimado (%)', unit: 'Provisional', kind: 'editable',
      disclosure: { expanded: showMarginDetails, onToggle: () => setShowMarginDetails(current => !current), label: 'Desplegar detalle de Margen estimado por NEGOCIO_DETALLE' },
      breakdown: showMarginDetails ? businessRows('margin') : undefined,
      breakdownNote: businessDetails.loading ? 'Cargando detalle de margen por negocio...'
        : businessDetails.error ? <span role="alert">No se pudo cargar el detalle por negocio: {businessDetails.error}{' '}
          <button type="button" className={styles.targetButton} onClick={businessDetails.retry}>Reintentar detalle</button></span>
        : businessNames.length === 0 ? 'Sin detalle por negocio disponible para estos filtros y escenarios.'
        : props.readOnly ? 'Detalle de margen por negocio de solo lectura. El margen total usa (suma de ventas - suma de costos) / suma de ventas.'
        : 'Editar el margen de un negocio recalcula su costo. El margen total usa (suma de ventas - suma de costos) / suma de ventas; los porcentajes no se suman. Los totales semestrales y anuales siguen la misma regla.',
      cells: rows.map((row) => {
        const key = row.year + '-' + row.month;
        const costIsManual = monthlyCosts[key] !== undefined;
        const hasHeldMargin = salesMarginBases[key] !== undefined || (row.margin !== null && (row.margin < 0 || row.margin > 100));
        const zeroSales = row.margin === null && row.sales === 0 && row.cost !== null && Number.isFinite(row.cost);
        return { kind: 'editable', props: { unit: 'margin', label: label('Margen estimado', row) + ' en porcentaje', min: costIsManual || hasHeldMargin ? undefined : 0, max: costIsManual || hasHeldMargin ? undefined : 100,
          manual: !costIsManual && (hasHeldMargin || monthlyMargins[key] !== undefined), value: costIsManual || hasHeldMargin ? row.margin ?? '' : monthlyMargins[key] ?? row.margin ?? '', origin: (row.marginOrigin ?? 'Supuesto general') + (zeroSales ? ' · No calculable: la venta mensual es cero.' : ''),
          placeholder: zeroSales ? '—' : 'Pendiente',
          onRestore: !props.businessMonths[key] && !costIsManual && (hasHeldMargin || monthlyMargins[key] !== undefined) ? () => onResetMargin(key) : undefined,
          restoreLabel: label('Restaurar margen sugerido', row), onChange: (raw) => onMarginChange(key, raw) } };
      }), references: <>{showToolboxMarginReference && (props.commercialData
        ? <MonthlySheetBudgetRow data={props.commercialData} months={rows.map(row => row.month)} kind="margin" />
        : <ToolboxReferenceRow budget={budget} months={rows.map((row) => row.month)} kind="margin" />)}{historicalRows('margin', 'Margen referencial')}</> },
    { id: 'opening', label: 'Stock inicial', unit: 'MM CLP · Apertura', kind: 'calculated', groupStart: 'inventory',
      cells: rows.map((row) => value(row.opening, row.sourceLabel ?? 'Cierre del mes anterior.')) },
    { id: 'receipts', label: 'Ingresos', unit: 'MM CLP · Recepciones', kind: 'editable',
      disclosure: { expanded: showReceiptCollections, onToggle: () => setShowReceiptCollections(current => !current), label: 'Desplegar ingresos por colección', text: 'Por colección' },
      breakdown: showReceiptCollections && props.receiptCollections ? !props.onReceiptCollectionChange ? receiptCollectionRows([props.receiptCollections], year, rows.map(row => row.month))
        : (props.receiptCollections.collections ?? []).filter(group => group.months.some(point => point.year === year && point.value !== null && (point.value !== 0 || point.sources?.includes('MANUAL')))
          || Object.keys(props.receiptCollectionDrafts ?? {}).some(key => { const [y, , name] = JSON.parse(key); return y === year && name === group.collection; }))
          .map(group => ({ id: JSON.stringify(['receipt-collection', group.collection]), label: group.collection ?? 'Sin colección', hierarchy: true,
            months: rows.map(row => row.month),
            semester: { rule: 'sum' as const, values: rows.map(row => ({ month: row.month, value: group.months.find(point => point.year === year && point.month === row.month)?.value ?? null })) },
            cells: rows.map(row => {
              const point = group.months.find(item => item.year === year && item.month === row.month);
              const draft = props.receiptCollectionDrafts?.[collectionDraftKey(year, row.month, group.collection)];
              const locked = row.readOnly || props.readOnly || props.receiptCollectionReference?.collections?.some(collection => collection.months.some(item => item.year === year && item.month === row.month && item.sources?.includes('CTO_ACUM_INGRESO')));
              if (locked) return { kind: 'value' as const, value: point?.value ?? null, unit: 'money' as const, provenance: 'Dato de origen; solo lectura.', showEmptyLabel: true, emptyLabel: '—' };
              return { kind: 'editable' as const, props: { label: `Ingreso ${group.collection ?? 'Sin colección'} ${row.month}/${year} en MM CLP`, min: 0,
                value: draft ?? point?.value ?? '', exactValue: point?.value ?? null, manual: draft !== undefined || point?.sources?.includes('MANUAL'),
                origin: 'Ingreso por colección; al modificar se recalcula el total mensual.', onChange: (raw: string) => props.onReceiptCollectionChange?.(row.month, group.collection, raw) } };
            }) })) : undefined,
      breakdownNote: props.receiptCollectionsLoading ? 'Cargando ingresos por colección...'
        : props.receiptCollectionsError ? 'No se pudo cargar el detalle por colección.'
        : props.onReceiptCollectionChange && props.receiptCollections ? 'En meses sin ingreso de Plan Flujo Inventario puedes editar las colecciones existentes; el total será su suma.'
        : !props.receiptCollections || receiptCollectionRows([props.receiptCollections], year, rows.map(row => row.month)).length === 0 ? 'Sin ingresos por colección para los filtros seleccionados.'
        : 'Detalle por colección de las fuentes de inventario y reporte acumulativo, solo lectura. Puede diferir del total si este usa compras o ajustes manuales.',
      cells: rows.map((row) => {
        const key = row.year + '-' + row.month;
        return { kind: 'editable', props: { label: label('Ingresos previstos', row) + ' en MM CLP', min: 0, manual: receipts[key] !== undefined,
          disabled: props.receiptCollections?.collections?.some(group => group.months.some(point => point.year === year && point.month === row.month && point.sources?.includes('MANUAL'))),
          value: receipts[key] ?? inputSuggestion(row.receipts), origin: row.receiptsOrigin, exactValue: row.receipts,
          onChange: (raw) => { forgetFinancialDaysDraft(key); setValidationError(null); onReceiptChange(key, raw); } } };
      }), references: historicalRows('receipts', 'Ingresos de mercadería') },
    { id: 'adjustments', label: 'Ajustes', unit: 'MM CLP · Calculado', kind: 'calculated',
      description: INVENTORY_ADJUSTMENT_FORMULA,
      cells: rows.map((row) => value(row.adjustments, INVENTORY_ADJUSTMENT_FORMULA)) },
    { id: 'cost', label: 'Salidas a costo', unit: 'Total · MM CLP', kind: 'editable', description: 'Base: -SUM(VENTA_COSTO) de Toolbox; sin REAL se usa el escenario de ventas del mes. Al editar la venta se conserva el margen y se recalcula el costo como Venta neta proyectada × (1 - Margen estimado / 100). Editar el costo directamente tiene prioridad hasta la siguiente edición de venta o margen.',
      disclosure: { expanded: showCostDetails, onToggle: () => setShowCostDetails(current => !current), label: 'Desplegar detalle de Salidas a costo por NEGOCIO_DETALLE' },
      breakdown: showCostDetails ? businessRows('cost') : undefined,
      breakdownNote: businessDetails.loading ? 'Cargando detalle de salidas a costo por negocio...'
        : businessDetails.error ? <span role="alert">No se pudo cargar el detalle por negocio: {businessDetails.error}{' '}
          <button type="button" className={styles.targetButton} onClick={businessDetails.retry}>Reintentar detalle</button></span>
        : businessNames.length === 0 ? 'Sin detalle por negocio disponible para estos filtros y escenarios.'
        : props.readOnly ? 'Detalle de salidas a costo por negocio de solo lectura. El total mensual suma los importes de cada negocio.'
        : 'El total mensual suma las salidas a costo de los negocios. Editar un costo recalcula el margen del negocio y del total, además del stock y los Días Financieros. Restaurar mes recupera la base.',
      cells: rows.map(row => {
        const key = `${row.year}-${row.month}`;
        return { kind: 'editable', props: { label: label('Salidas a costo', row) + ' en MM CLP', min: monthlyCosts[key] !== undefined || row.cost === null || row.cost >= 0 ? 0 : undefined,
          manual: monthlyCosts[key] !== undefined, value: monthlyCosts[key] ?? row.cost ?? '', exactValue: row.cost,
          origin: row.costOrigin ?? 'Venta × (1 - margen / 100).', onChange: raw => onCostChange(key, raw),
          onRestore: !props.businessMonths[key] && monthlyCosts[key] !== undefined ? () => onResetCost(key) : undefined,
          restoreLabel: label('Restaurar salidas a costo sugeridas', row) } };
      }), references: historicalRows('cost', 'Salidas a costo') },
    { id: 'closing', label: 'Stock final proyectado', unit: 'MM CLP · Cierre', kind: 'calculated', emphasis: 'closing',
      cells: rows.map((row) => value(row.closing, 'Saldo mensual.' + (row.missing.length ? ' Datos de origen ausentes: ' + row.missing.join(', ') + '.' : ''), {
        negative: row.closing !== null && row.closing < 0,
        warning: row.closing !== null && row.closing < 0 ? 'Stock negativo' : undefined,
      })), references: historicalRows('closing', 'Stock final') },
  ];

  // Historical and unavailable calendar months must not expose edits ignored by the engine.
  for (const gridRow of gridRows) {
    gridRow.cells = gridRow.cells.map((cell, index) => {
      const row = rows[index];
      if (row.actual && ['sales', 'margin', 'cost', 'variation'].includes(gridRow.id)) {
        if (gridRow.id === 'variation') {
          const reference = variationReferenceFor(row.month);
          return value(variationFromSales(reference?.value, row.sales), 'Calculado con venta REAL de Toolbox.', { unit: 'percent' });
        }
        const field = gridRow.id as 'sales' | 'margin' | 'cost';
        const origin = field === 'sales' ? row.salesOrigin : field === 'cost' ? row.costOrigin : row.marginOrigin;
        return value(row[field], (origin ?? 'Toolbox · REAL') + ' · Solo lectura', { unit: field === 'margin' ? 'margin' : 'money',
          originData: planningActualOrigin(row[field], origin ?? 'Toolbox · REAL') });
      }
      if (!props.readOnly && !row.readOnly) {
        if (cell.kind === 'editable' && ['sales', 'margin', 'cost'].includes(gridRow.id)) {
          return { ...cell, props: { ...cell.props, originData: planningActualOrigin(cell.props.value, cell.props.origin, cell.props.manual) } };
        }
        return cell;
      }
      if (gridRow.id === 'adjustments') return cell;
      const provenance = row.sourceLabel ?? 'Solo lectura';
      if (gridRow.id === 'variation') {
        const reference = variationReferenceFor(row.month);
        return value(variationFromSales(reference?.value, row.sales), `((Venta neta ${year} / venta neta ${year - 1}) - 1) × 100. ${reference?.origin ?? 'Sin referencia disponible'}. ${provenance}`
          + (!reference || reference.value === 0 || row.sales === null ? ' Sin datos suficientes o referencia cero: variación 0 por criterio de Hoja mensual.' : ''), {
          unit: 'percent', emptyLabel: reference?.value === 0 ? '—' : 'Pendiente',
        });
      }
      const field = gridRow.id as 'sales' | 'margin' | 'opening' | 'receipts' | 'adjustments' | 'cost' | 'closing';
      const origin = field === 'sales' ? row.salesOrigin : field === 'receipts' ? row.receiptsOrigin : field === 'cost' ? row.costOrigin ?? provenance : field === 'margin' ? row.marginOrigin ?? provenance : provenance;
      const zeroSalesMargin = field === 'margin' && row.margin === null && row.sales === 0 && row.cost !== null && Number.isFinite(row.cost);
      return value(row[field], origin + (zeroSalesMargin ? ' · No calculable: la venta mensual es cero.' : ''), { unit: field === 'margin' ? 'margin' : 'money',
        emptyLabel: zeroSalesMargin ? '—' : 'Pendiente',
        originData: ['sales', 'margin', 'cost'].includes(field) ? planningActualOrigin(row[field], origin) : undefined });
    });
  }

  const series = (field: 'sales' | 'cost' | 'receipts' | 'adjustments' | 'opening' | 'closing'): SemesterSeries => rows.map((row) => ({ month: row.month, value: row[field] }));
  const semesterRows: MonthlyGridRow[] = gridRows.map((gridRow) => {
    let semester: SemesterRule | undefined;
    if (gridRow.id === 'margin') semester = { rule: 'margin', sales: series('sales'), cost: series('cost') };
    else if (gridRow.id === 'variation') semester = { rule: 'variation', sales: series('sales'), reference: rows.map((row) => {
      return { month: row.month, value: variationReferenceFor(row.month)?.value };
    }) };
    else if (gridRow.id === 'opening' || gridRow.id === 'closing') semester = { rule: gridRow.id, values: series(gridRow.id) };
    else if (gridRow.id === 'sales' || gridRow.id === 'cost' || gridRow.id === 'receipts' || gridRow.id === 'adjustments') semester = { rule: 'sum', values: series(gridRow.id) };
    return { ...gridRow, kind: props.readOnly && gridRow.kind === 'editable' ? 'calculated' : gridRow.kind, semester };
  });
  const comparisonData = (historicalYear: number) => {
    const calendar = scenarioYearMonths(scenarioMonths, history, historicalYear, props.sourcedSales, props.sourcedCosts, props.sourcedMargins, props.sourcedReceipts);
    const sales = (month: number) => {
      if (props.commercialData && (historicalYear === year - 1 || historicalYear === year - 2))
        return monthlySheetComparison(props.commercialData, historicalYear, month, 'sales').value;
      if (historicalYear === 2024 || historicalYear === 2025) return historicalToolboxSales(props.sourcedSales, historicalYear, month).value;
      return calendar.find(row => row.month === month)?.sales ?? null;
    };
    return { calendar, sales };
  };
  const accountingRow = accountingMarginRow(props.accountingMargin ?? null, year, rows.map(row => row.month), series('sales'), visibleYears.length > 0);
  if (accountingRow) semesterRows.splice(semesterRows.findIndex(row => row.id === 'margin') + 1, 0, { ...accountingRow,
    references: props.versionScope && visibleYears.map(historicalYear => <AccountingMarginHistoryRow key={historicalYear} {...props.versionScope!}
      year={historicalYear} months={rows.map(row => row.month)} {...comparisonData(historicalYear)} savedMonths={props.comparisonSavedMonths ?? []} />),
  });
  const royaltySource = props.royalty ? { ...props.royalty, months: props.royalty.months.map(point => {
    const key = `${year}-${point.month}`;
    const row = rows.find(item => item.month === point.month), raw = props.royaltyOverrides?.[key];
    if (!row || row.actual) return point;
    if (raw === undefined && Object.hasOwn(props.savedRoyalties ?? {}, key)) {
      const derived = props.savedRoyalties![key];
      return { ...point, value: derived !== null && row.sales !== null ? derived * row.sales / 100 : null,
        derived: true, records: 1 };
    }
    if (raw === undefined) return point;
    const number = raw.trim() === '' ? NaN : Number(raw);
    return { ...point, value: Number.isFinite(number) && row.sales !== null ? number * row.sales / 100 : null, manual: true, records: 1 };
  }) } : null;
  const royalty = royaltyRow(royaltySource, year, series('sales'));
  const royaltyCells: MonthlyGridCell[] = royalty.cells.map((cell, index) => {
    const row = rows[index], key = `${row.year}-${row.month}`, raw = props.royaltyOverrides?.[key];
    if (props.readOnly || row.readOnly || row.actual || !props.royaltyEditable || !props.onRoyaltyChange) return cell;
    return { kind: 'editable', props: { unit: 'margin', label: `Royalty ${row.month}/${row.year} en porcentaje`,
      value: raw ?? cell.value ?? '', manual: raw !== undefined, origin: raw !== undefined ? 'Royalty manual; margen contable = margen estimado + royalty' : cell.provenance,
      onChange: value => props.onRoyaltyChange!(key, value) } };
  });
  if (props.versionScope && showRoyalty(props.versionScope.brand, props.versionScope.className)) semesterRows.splice(semesterRows.findIndex(row => row.id === 'margin') + 1, 0, { ...royalty, kind: 'editable', cells: royaltyCells,
    references: props.versionScope && visibleYears.map(historicalYear => {
      return <RoyaltyHistoryRow key={historicalYear} {...props.versionScope!} year={historicalYear}
        months={rows.map(row => row.month)} {...comparisonData(historicalYear)} savedMonths={props.comparisonSavedMonths ?? []} />;
    }) });
  const financialDays = (month: number) => calculatePlanningFinancialDays(rows, year, month);
  const financialDaysRow: MonthlyGridRow = {
    id: 'financial-days', label: 'Días Financieros', unit: 'Días · Acumulado enero–mes', kind: props.readOnly ? 'calculated' : 'editable',
    groupStart: 'ratios',
    description: PLANNING_FINANCIAL_DAYS_FORMULA + '. Editar los días de un mes habilitado recalcula sus Ingresos previstos y los saldos posteriores.',
    cells: rows.map((row): MonthlyGridCell => {
      const indicator = financialDays(row.month);
      const key = `${row.year}-${row.month}`;
      const draft = financialDaysDrafts[key];
      const target = draft === undefined || draft.trim() === '' ? indicator.value : Number(draft);
      const result = calculatePlanningReceiptsFromFinancialDays(rows, year, row.month, target);
      const calculated = planningFinancialDaysCell(indicator, `financial-days-${year}-${row.month}`);
      if (props.readOnly || row.readOnly || !result.canEdit) return { ...calculated,
        provenance: calculated.provenance + ' ' + (result.error ?? 'Mes de solo lectura.') };
      return { kind: 'editable', props: { unit: 'days', label: label('Días Financieros', row),
        value: draft ?? indicator.value ?? '', exactValue: draft === undefined ? indicator.value : undefined,
        min: draft === undefined && indicator.value !== null && indicator.value < 0 ? undefined : 0,
        manual: draft !== undefined || receipts[key] !== undefined,
        error: draft !== undefined && draft.trim() !== '' ? result.error ?? undefined : undefined,
        origin: indicator.description + ' Al editar: Ingresos previstos = ' + PLANNING_FINANCIAL_DAYS_RECEIPTS_FORMULA + '.',
        onBlur: () => { if (draft?.trim() === '' || !result.error) forgetFinancialDaysDraft(key); },
        onChange: raw => {
          setFinancialDaysDrafts(current => ({ ...current, [key]: raw }));
          setValidationError(null);
          if (raw.trim() === '') return;
          const calculatedReceipts = calculatePlanningReceiptsFromFinancialDays(rows, year, row.month, Number(raw));
          if (calculatedReceipts.receipts !== null) onReceiptChange(key, String(calculatedReceipts.receipts));
        } } };
    }),
    periodCells: planningFinancialPeriodCells(financialDays),
    references: <PlanningDaysHistoryRows years={visibleYears} months={rows.map(row => row.month)} history={history}
      sourcedCosts={props.sourcedCosts} scenarioMonths={scenarioMonths} indicator="financial-days" />,
  };
  const coverageMonths = [...rows, ...scenarioYearMonths(scenarioMonths, history, year + 1, props.sourcedSales, props.sourcedCosts)];
  const coverageDays = (month: number) => calculatePlanningCoverageDays(coverageMonths, year, month);
  const coverageDaysRow: MonthlyGridRow = {
    id: 'coverage-days', label: 'Días Cobertura', unit: 'Días · 12 meses siguientes', kind: 'calculated',
    description: PLANNING_COVERAGE_DAYS_FORMULA,
    cells: rows.map(row => planningCoverageDaysCell(coverageDays(row.month), `coverage-days-${year}-${row.month}`)),
    periodCells: planningCoveragePeriodCells(coverageDays),
    references: <PlanningDaysHistoryRows years={visibleYears} months={rows.map(row => row.month)} history={history}
      sourcedCosts={props.sourcedCosts} scenarioMonths={scenarioMonths} indicator="coverage-days" />,
  };
  const gmroi = (month: number) => calculatePlanningGmroi(rows, props.accountingMargin ?? null, year, month);
  const gmroiRow: MonthlyGridRow = {
    id: 'gmroi', label: 'GMROI', unit: 'Veces · Anualizado enero–mes', kind: 'calculated',
    description: PLANNING_GMROI_FORMULA,
    cells: rows.map(row => planningGmroiCell(gmroi(row.month))),
    periodCells: planningGmroiPeriodCells(gmroi),
  };

  const snapshotSheet = (): AnnualPlanVersionMonth[] | null => {
    if (props.readOnly) return null;
    if (Object.entries(props.receiptCollectionDrafts ?? {}).some(([key, raw]) => { const [y, month] = JSON.parse(key); return y === year && month !== 0 && (raw.trim() === '' || !Number.isFinite(Number(raw)) || Number(raw) < 0); })) {
      setValidationError('Corrige los valores de ingresos por colección antes de guardar.'); return null;
    }
    if (props.receiptCollections && rows.some(row => props.receiptCollections!.collections?.some(group => group.months.some(point => point.year === year && point.month === row.month && point.sources?.includes('MANUAL')))
      && (row.receipts === null || Math.abs(row.receipts - collectionMonthTotal(props.receiptCollections!, year, row.month)) > 1e-8 * Math.max(1, Math.abs(row.receipts))))) {
      setValidationError('El ingreso mensual debe coincidir con la suma de sus colecciones.'); return null;
    }
    if (props.receiptCollectionsLoading || props.receiptCollectionsError || props.receiptCollections === null
      || (props.receiptCollections && (!Array.isArray(props.receiptCollections.collections)
        || (props.versionScope && (props.receiptCollections.brand !== props.versionScope.brand || props.receiptCollections.className !== props.versionScope.className))
        || (props.receiptCollections.years && !props.receiptCollections.years.includes(year))))) {
      setValidationError('Espera la carga del detalle de ingresos por colección o reintenta antes de guardar.'); return null;
    }
    if (props.royaltyRequired && !props.royalty) { setValidationError('Espera la carga de royalty o reintenta antes de guardar.'); return null; }
    if (financialDaysErrors.length) { setValidationError('Corrige los objetivos de Días Financieros antes de guardar.'); return null; }
    if (rows.some(row => !row.actual && props.royaltyDrafts?.[`${row.year}-${row.month}`] !== undefined
      && (props.royaltyDrafts![`${row.year}-${row.month}`].trim() === '' || !Number.isFinite(Number(props.royaltyDrafts![`${row.year}-${row.month}`]))))) {
      setValidationError('Ingresa un porcentaje de royalty válido antes de guardar.'); return null;
    }
    try {
      Object.entries(props.businessMonths).filter(([key]) => key.startsWith(year + '-')
        && !rows.some(row => row.actual && `${row.year}-${row.month}` === key)).forEach(([, entries]) => validateBusinessPlan(entries));
    } catch (error) { setValidationError(error instanceof Error ? error.message : 'Corrige el detalle por negocio antes de guardar.'); return null; }
    const invalid = [
      { values: monthlySales, min: 0, max: Number.MAX_VALUE }, { values: monthlyMargins, min: 0, max: 100 },
      { values: receipts, min: 0, max: Number.MAX_VALUE }, { values: monthlyCosts, min: 0, max: Number.MAX_VALUE },
    ].some(({ values, min, max }) => Object.entries(values).some(([key, raw]) => key.startsWith(year + '-')
      && raw.trim() !== '' && (!Number.isFinite(Number(raw)) || Number(raw) < min || Number(raw) > max)));
    if (invalid) { setValidationError('Corrige los valores inválidos antes de guardar. Ventas e ingresos deben ser no negativos y el margen debe estar entre 0% y 100%.'); return null; }
    setValidationError(null);
    const accountingSource = props.accountingMargin?.year === year && props.accountingMargin.scenario === `${year}E` ? props.accountingMargin : null;
    return rows.map((row, index) => ({ ...row,
      royalty: royalty.cells[index]?.value ?? null,
      royaltyOverride: !row.actual && props.royaltyOverrides?.[`${row.year}-${row.month}`] !== undefined
        ? Number(props.royaltyOverrides[`${row.year}-${row.month}`]) : null,
      businessDetails: row.actual ? undefined : props.businessMonths[`${row.year}-${row.month}`],
      ...(props.receiptCollections ? { receiptCollectionDetails: receiptCollectionSnapshot(props.receiptCollections, year, row.month) } : {}),
      previousYearSales: variationReferenceFor(row.month)?.value ?? null,
      variation: variationFromSales(variationReferenceFor(row.month)?.value, row.sales),
      inventoryDays: financialDays(row.month).value,
      coverageDays: coverageDays(row.month).value,
      gmroi: gmroi(row.month).value,
      accountingMarginAmount: accountingSource?.months.find(point => point.month === row.month)?.value ?? null,
      accountingMarginPct: accountingMarginPercent(accountingSource?.months.find(point => point.month === row.month)?.value, row.sales),
    }));
  };
  const saveSheet = async () => {
    const months = snapshotSheet();
    return months && persistence ? persistence.onSave(months) : false;
  };
  useEffect(() => {
    if (!props.saveRequestRef) return;
    props.saveRequestRef.current = saveSheet;
    return () => { if (props.saveRequestRef) props.saveRequestRef.current = null; };
  });
  const saveAction = !props.readOnly && persistence && <button type="button" className={styles.planSaveButton} disabled={persistence.saving} aria-busy={persistence.saving} onClick={() => { void saveSheet(); }}>
    {persistence.saving ? <LoaderCircle size={19} className={styles.planSaveSpinner} aria-hidden="true" /> : <Save size={19} aria-hidden="true" />}
    {persistence.saving ? 'Guardando...' : 'GUARDAR'}
  </button>;

  return <div className={styles.panelStack}>
    {(!viewingVersion || selectedVersion) && <section aria-label={`Resumen de planificacion ${year}`} className={`${styles.kpiGrid} ${styles.planningKpis}`}>
      {kpis.map((kpi) => <div key={kpi.label} className={styles.kpi}
        data-accounting-margin-kpi={kpi.unit === '%' ? 'planning' : undefined}
        data-accounting-margin-value={kpi.unit === '%' ? kpi.value ?? undefined : undefined}>
        <span className={styles.kpiLabel}>{kpi.label}</span>
        <strong className={styles.planningKpiValue}>
          <span>{kpi.unit === '%' ? formatPlanningMargin(kpi.value !== null && Number.isFinite(kpi.value) ? kpi.value : 0) : formatPlanningMoney(kpi.value !== null && Number.isFinite(kpi.value) ? kpi.value : 0, 0)}</span>
          {kpi.value !== null && <small>{kpi.unit}</small>}
        </strong>
        <span className={styles.kpiDetail}>{kpi.value === null ? 'Sin datos suficientes: se muestra 0' : kpi.detail ?? (viewingVersion ? `Versión guardada ${year}` : `Simulación ${year}`)}</span>
      </div>)}
    </section>}

    {!viewingVersion && financialDaysErrors.length > 0 && <div className={styles.scenarioMissing} role="alert">
      {financialDaysErrors.map(error => <p key={error}>{error}</p>)}
    </div>}
    {!viewingVersion && !persistence && validationError && <p className={styles.scenarioMissing} role="alert">{validationError}</p>}
    <MonthlyPlanningGrid mode="class" year={year} readOnly={viewingVersion || Boolean(props.readOnly)}
      showComparisons={!viewingVersion} readOnlyLabel={viewingVersion ? 'Versión guardada · Solo lectura' : 'Acceso de solo lectura'}
      rows={viewingVersion ? selectedVersion ? monthlyPlanVersionGrid(selectedVersion) : [] : [...semesterRows, financialDaysRow, coverageDaysRow, gmroiRow]}
      controls={props.versionScope && props.versions && <MonthlyPlanVersionBrowser filters={{ ...props.versionScope, year }} selection={props.versions}
        onRestore={!props.readOnly && props.onRestoreVersion && selectedVersion ? () => {
          if (persistence?.dirty && !window.confirm('Hay cambios sin guardar en el forecast. Recuperar esta versión reemplazará el borrador actual. ¿Continuar?')) return;
          props.onRestoreVersion?.(selectedVersion); props.versions?.select('');
        } : undefined} />}
      bodyStatus={viewingVersion && !selectedVersion && <p role="status">{props.versions?.loadingVersion ? 'Cargando los 12 meses de la versión seleccionada…' : 'Selecciona otra versión, reintenta la consulta o vuelve a la hoja actual.'}</p>}
      actions={!viewingVersion && !props.readOnly && (props.versionScope ? <>
      {saveAction}
      <MonthlyPlanVersions key={`${props.versionScope.brand}|${props.versionScope.className}|${year}`}
        filters={{ ...props.versionScope, year }} readSnapshot={snapshotSheet} disabled={persistence?.saving} onSaved={props.versions?.saved} />
      </> : saveAction)}
      status={!viewingVersion && !props.readOnly && persistence && <MonthlyPlanSaveStatus year={year} {...persistence} error={validationError || persistence.error}
        onReload={persistence.error ? persistence.onReload : undefined} />}
      months={(selectedVersion?.months ?? rows).map((row) => {
        const key = row.year + '-' + row.month;
        const actual = [props.sourcedSales, props.sourcedCosts, props.sourcedMargins].some(source =>
          source?.[key] && planningActualOrigin(source[key].value, source[key].origin) === 'REAL');
        return { month: row.month, originData: !viewingVersion && actual ? 'REAL' as const : undefined,
          edited: !viewingVersion && (props.editedBusinessMonths.includes(key) || [monthlySales, monthlyMargins, monthlyCosts, receipts, props.royaltyDrafts ?? {}].some(values => values[key] !== undefined)) };
      })}
      regionLabel={(viewingVersion ? 'Hoja mensual de versión guardada ' : props.readOnly || rows.every(row => row.readOnly) ? 'Hoja mensual de consulta ' : 'Hoja mensual editable ') + year}
      onRestoreMonth={(month) => { const key = year + '-' + month; onResetMonth(key); forgetDraft(key); forgetFinancialDaysDraft(key); setValidationError(null); }}
      comparisons={{ availableYears, selectedYears: visibleYears, onYearsChange: onComparisonYearsChange,
        budgetYear: props.commercialData?.year,
        toolbox: { enabled: props.commercialData ? props.commercialData.budget.some(row => row.sales !== null) : Boolean(budget && budget.availability !== 'missing'), visible: showToolboxReference, onChange: onToolboxReferenceChange },
        toolboxMargin: { enabled: props.commercialData ? props.commercialData.budget.some(row => row.margin !== null) : Boolean(budget && budget.availability !== 'missing'), visible: showToolboxMarginReference, onChange: onToolboxMarginReferenceChange },
      }} />

  </div>;
}
