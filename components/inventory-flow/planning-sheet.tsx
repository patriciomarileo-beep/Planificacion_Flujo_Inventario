'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';
import type { InventoryBudget, SalesSource } from '@/lib/inventory-budget';
import type { InventoryMonth } from './demo-data';
import { MONTHS } from './demo-data';
import { formatPlanningMargin } from './planning-number-format';
import { FlowChart } from './flow-chart';
import { availableHistoricalYears, salesFromVariation, summarizePlan, variationFromSales } from './planning-model';
import type { SemesterRule, SemesterSeries } from './semester-totals';
import { MonthlyPlanningGrid } from './monthly-planning-grid';
import type { MonthlyGridRow, MonthlyValueCell } from './monthly-planning-grid';
import { PlanningHistoryRows } from './planning-history-rows';
import { ToolboxReferenceRow } from './toolbox-reference-row';
import { calculateInventoryDays } from './inventory-target-model';
import { HISTORICAL_DAYS_NOTE } from './historical-days';
import { calculateProjectedFinancialDays, projectedFinancialDaysCell, projectedFinancialPeriodCells } from './projected-financial-days';
import type { ProjectionContext, ScenarioMonth } from './projection-model';
import type { CalendarScenarioMonth } from './scenario-year';
import { previousYearSalesReference } from './scenario-year';
import styles from './inventory-flow.module.css';

interface PlanningSheetProps {
  year: number;
  rows: CalendarScenarioMonth[];
  scenarioMonths: ScenarioMonth[];
  completed: InventoryMonth[];
  history: InventoryMonth[];
  context: ProjectionContext;
  monthlySales: Record<string, string>;
  monthlyMargins: Record<string, string>;
  receipts: Record<string, string>;
  adjustments: Record<string, string>;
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
  onReceiptChange: (key: string, value: string) => void;
  onAdjustmentChange: (key: string, value: string) => void;
  onResetMonth: (key: string) => void;
  inventoryTarget?: ReactNode;
}

const format = (value: number | null | undefined) => value === null || value === undefined || !Number.isFinite(value)
  ? 'Pendiente' : new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }).format(value);
const inputSuggestion = (value: number | null) => value === null ? '' : Number(value.toFixed(2));

export function PlanningSheet(props: PlanningSheetProps) {
  const { year, rows, scenarioMonths, completed, history, context, monthlySales, monthlyMargins, receipts, adjustments,
    comparisonYears, onComparisonYearsChange, salesSource, budget, showToolboxReference, onToolboxReferenceChange,
    showToolboxMarginReference, onToolboxMarginReferenceChange,
    onSalesChange, onMarginChange, onResetMargin, onReceiptChange, onAdjustmentChange, onResetMonth, inventoryTarget } = props;
  const [variationDrafts, setVariationDrafts] = useState<Record<string, string>>({});
  const summary = summarizePlan(rows, year);
  const availableYears = availableHistoricalYears(history).filter((historicalYear) => historicalYear < year);
  const visibleYears = availableYears.filter((historicalYear) => comparisonYears.includes(historicalYear));
  const usesToolbox = salesSource === 'toolbox' && year === 2027;
  const historicalRows = (indicator: 'sales' | 'margin' | 'receipts' | 'cost' | 'closing' | 'days', concept: string) => (
    <PlanningHistoryRows years={visibleYears} months={rows.map((row) => row.month)} history={history} indicator={indicator} label={concept} />
  );
  const referenceFor = (month: number) => {
    const reference = context.salesReferences[month];
    return reference ? history.find((row) => row.year === reference.year && row.month === month) : undefined;
  };
  const variationReferenceFor = (month: number) => previousYearSalesReference(scenarioMonths, history, year, month);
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
  const financialDays = (month: number) => calculateProjectedFinancialDays(scenarioMonths, year, month, {
    scope: budget ? budget.brand + '/' + budget.className + ' (Clase completa)' : 'Marca/Clase seleccionadas (Clase completa)',
  });
  const gridRows: MonthlyGridRow[] = [
    { id: 'sales', label: 'Venta neta proyectada', unit: 'MM CLP · Editable', kind: 'editable', groupStart: 'commercial', emphasis: 'sales',
      cells: rows.map((row) => {
        const key = row.year + '-' + row.month;
        return { kind: 'editable', props: { label: label('Venta neta', row) + ' en MM CLP', min: 0, manual: monthlySales[key] !== undefined,
          value: monthlySales[key] ?? row.sales ?? '', origin: monthlySales[key] !== undefined ? 'Manual mensual' : 'Sugerida: ' + row.salesOrigin,
          exactValue: row.sales, onChange: (raw) => { forgetDraft(key); onSalesChange(key, raw); } } };
      }), references: <>{showToolboxReference && <ToolboxReferenceRow budget={budget} months={rows.map((row) => row.month)} />}{historicalRows('sales', 'Venta neta')}</> },
    { id: 'variation', label: 'Variación vs. referencia',
      unit: `% · Año anterior ${year - 1}`, kind: 'editable',
      description: '((Venta neta del año planificado / venta neta del mismo mes del año anterior) - 1) × 100.',
      cells: rows.map((row) => {
        const key = row.year + '-' + row.month;
        const reference = variationReferenceFor(row.month);
        const zeroBase = reference?.value === 0;
        const variation = variationFromSales(reference?.value, row.sales);
        return { kind: 'editable', props: { unit: 'percent', label: label('Variacion de venta', row) + ' en porcentaje', min: -100,
          disabled: !reference || zeroBase, manual: monthlySales[key] !== undefined,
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
    { id: 'margin', label: 'Margen estimado (%)', unit: 'Provisional', kind: 'editable',
      cells: rows.map((row) => {
        const key = row.year + '-' + row.month;
        return { kind: 'editable', props: { unit: 'margin', label: label('Margen estimado', row) + ' en porcentaje', min: 0, max: 100,
          manual: monthlyMargins[key] !== undefined, value: monthlyMargins[key] ?? row.margin ?? '', origin: row.marginOrigin ?? 'Supuesto general',
          placeholder: usesToolbox && monthlyMargins[key] === undefined && row.margin === null ? 'No calculable' : 'Pendiente',
          onRestore: monthlyMargins[key] !== undefined ? () => onResetMargin(key) : undefined,
          restoreLabel: label('Restaurar margen sugerido', row), onChange: (raw) => onMarginChange(key, raw) } };
      }), references: <>{showToolboxMarginReference && <ToolboxReferenceRow budget={budget} months={rows.map((row) => row.month)} kind="margin" />}{historicalRows('margin', 'Margen referencial')}</> },
    { id: 'opening', label: 'Stock inicial', unit: 'MM CLP · Apertura', kind: 'calculated', groupStart: 'inventory',
      cells: rows.map((row) => value(row.opening, 'Cierre del mes anterior.')) },
    { id: 'receipts', label: 'Ingresos previstos', unit: 'MM CLP · Recepciones', kind: 'editable',
      cells: rows.map((row) => {
        const key = row.year + '-' + row.month;
        return { kind: 'editable', props: { label: label('Ingresos previstos', row) + ' en MM CLP', min: 0, manual: receipts[key] !== undefined,
          value: receipts[key] ?? inputSuggestion(row.receipts), origin: row.receiptsOrigin, exactValue: row.receipts,
          onChange: (raw) => onReceiptChange(key, raw) } };
      }), references: historicalRows('receipts', 'Ingresos de mercadería') },
    { id: 'adjustments', label: 'Ajustes previstos', unit: 'MM CLP · Hipótesis 0', kind: 'editable',
      cells: rows.map((row) => {
        const key = row.year + '-' + row.month;
        return { kind: 'editable', props: { label: label('Ajustes previstos', row) + ' en MM CLP', manual: adjustments[key] !== undefined,
          value: adjustments[key] ?? '0', origin: adjustments[key] === undefined ? 'Hipótesis 0' : 'Manual mensual',
          onChange: (raw) => onAdjustmentChange(key, raw) } };
      }) },
    { id: 'cost', label: 'Salidas a costo', unit: 'MM CLP · Calculado', kind: 'calculated', description: 'Venta × (1 - margen / 100)',
      cells: rows.map((row) => value(row.cost, 'Venta × (1 - margen / 100).')), references: historicalRows('cost', 'Salidas a costo') },
    { id: 'closing', label: 'Stock final proyectado', unit: 'MM CLP · Cierre', kind: 'calculated', emphasis: 'closing',
      cells: rows.map((row) => value(row.closing, 'Saldo mensual.', {
        negative: row.closing !== null && row.closing < 0,
        warning: [row.closing !== null && row.closing < 0 ? 'Stock negativo' : '', row.missing.length > 0 ? 'Pendiente: ' + row.missing.join(', ') : ''].filter(Boolean).join(' · '),
      })), references: historicalRows('closing', 'Stock final') },
    { id: 'days', label: year === 2027 ? 'Días financieros estimados' : 'Días de inventario estimados',
      unit: year === 2027 ? 'Días · DIAS_FINAN adaptada' : 'Días · Provisional', kind: 'calculated', emphasis: 'days',
      description: year === 2027 ? 'DIAS_FINAN adaptada: stock final / costo diario acumulado desde enero. Clase completa; pendiente de validación financiera.' : 'Indicador provisional: pendiente de validación financiera con Hugo',
      periodCells: year === 2027 ? projectedFinancialPeriodCells(financialDays) : undefined,
      cells: rows.map((row) => {
        if (row.year === 2027) return projectedFinancialDaysCell(financialDays(row.month), 'inventory-days-' + row.year + '-' + row.month);
        const indicator = calculateInventoryDays(scenarioMonths, row.year, row.month);
        const first = indicator.reference[0], last = indicator.reference[5];
        const description = [
          'Indicador provisional, pendiente de validación financiera con Hugo.',
          'Cierre: ' + MONTHS[row.month - 1] + ' ' + row.year + '; stock final: ' + format(indicator.closing) + ' MM CLP.',
          'Ventana posterior: ' + MONTHS[first.month - 1] + ' ' + first.year + '–' + MONTHS[last.month - 1] + ' ' + last.year + '.',
          'Costo proyectado total: ' + format(indicator.totalCost) + ' MM CLP.',
          'Costo diario: ' + (indicator.dailyCost === null ? 'Pendiente' : new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 }).format(indicator.dailyCost)) + ' MM CLP/día (costo total / 180).',
          'Días estimados = stock final / costo diario.', ...indicator.errors,
        ].join('\n');
        return value(indicator.currentDays, description, { unit: 'days', focusable: true, testId: 'inventory-days-' + row.year + '-' + row.month });
      }), references: historicalRows('days', 'Días de inventario históricos') },
  ];

  // Historical and unavailable calendar months must not expose edits ignored by the engine.
  for (const gridRow of gridRows) {
    gridRow.cells = gridRow.cells.map((cell, index) => {
      const row = rows[index];
      if (!row.readOnly) return cell;
      const provenance = row.sourceLabel ?? 'Solo lectura';
      if (gridRow.id === 'variation') {
        const reference = variationReferenceFor(row.month);
        return value(variationFromSales(reference?.value, row.sales), `((Venta neta ${year} / venta neta ${year - 1}) - 1) × 100. ${provenance}`, {
          unit: 'percent', emptyLabel: reference?.value === 0 ? 'No calculable' : 'Pendiente',
        });
      }
      if (gridRow.id === 'days') {
        return value(null, provenance, { unit: 'days' });
      }
      const field = gridRow.id as 'sales' | 'margin' | 'opening' | 'receipts' | 'adjustments' | 'cost' | 'closing';
      return value(row[field], provenance, { unit: field === 'margin' ? 'margin' : 'money' });
    });
  }

  const series = (field: 'sales' | 'cost' | 'receipts' | 'adjustments' | 'opening' | 'closing'): SemesterSeries => rows.map((row) => ({ month: row.month, value: row[field] }));
  const semesterRows = gridRows.map((gridRow) => {
    let semester: SemesterRule | undefined;
    if (gridRow.id === 'margin') semester = { rule: 'margin', sales: series('sales'), cost: series('cost') };
    else if (gridRow.id === 'variation') semester = { rule: 'variation', sales: series('sales'), reference: rows.map((row) => {
      return { month: row.month, value: variationReferenceFor(row.month)?.value };
    }) };
    else if (gridRow.id === 'days') semester = { rule: 'days', values: gridRow.cells.map((cell, index) => ({ month: rows[index].month, value: cell.kind === 'value' ? cell.value : null })) };
    else if (gridRow.id === 'opening' || gridRow.id === 'closing') semester = { rule: gridRow.id, values: series(gridRow.id) };
    else if (gridRow.id === 'sales' || gridRow.id === 'cost' || gridRow.id === 'receipts' || gridRow.id === 'adjustments') semester = { rule: 'sum', values: series(gridRow.id) };
    return { ...gridRow, semester };
  });

  return <div className={styles.panelStack}>
    <section aria-label={`Resumen de planificacion ${year}`} className={styles.kpiGrid}>
      {kpis.map((kpi) => <div key={kpi.label} className={styles.kpi}>
        <span className={styles.kpiLabel}>{kpi.label}</span>
        <strong>{kpi.unit === '%' && kpi.value !== null ? formatPlanningMargin(kpi.value) : format(kpi.value)} {kpi.value !== null && <small>{kpi.unit}</small>}</strong>
        <span className={styles.kpiDetail}>{kpi.value === null ? 'Información insuficiente' : kpi.detail ?? `Simulación ${year}`}</span>
      </div>)}
    </section>

    {year === 2027 && inventoryTarget && <p className={styles.planFootnote}>Objetivos de inventario: mantienen seis meses futuros / 180. Sus días no corresponden a los días financieros acumulados de la hoja.</p>}
    {inventoryTarget}
    {visibleYears.length > 0 && <p className={styles.planFootnote}>{HISTORICAL_DAYS_NOTE}</p>}
    <MonthlyPlanningGrid mode="class" year={year} rows={semesterRows}
      months={rows.map((row) => ({ month: row.month, edited: [monthlySales, monthlyMargins, receipts, adjustments].some((values) => values[row.year + '-' + row.month] !== undefined) }))}
      regionLabel={'Hoja mensual editable ' + year}
      onRestoreMonth={(month) => { const key = year + '-' + month; onResetMonth(key); forgetDraft(key); }}
      comparisons={{ availableYears, selectedYears: visibleYears, onYearsChange: onComparisonYearsChange,
        toolbox: { enabled: Boolean(budget && budget.availability !== 'missing'), visible: showToolboxReference, onChange: onToolboxReferenceChange },
        toolboxMargin: { enabled: Boolean(budget && budget.availability !== 'missing'), visible: showToolboxMarginReference, onChange: onToolboxMarginReferenceChange },
      }} />

    <details className={styles.projectionReferences}>
      <summary>Procedencia de los supuestos · Solo lectura</summary>
      <p>Referencias históricas del motor, independientes de los años visibles en la hoja. Pueden incluir fallback de ventas y meses incompletos.
        {usesToolbox && ' En 2027, la venta sugerida utiliza Toolbox; estos históricos permanecen como comparación. Los ingresos conservan su referencia histórica.'}</p>
      <dl className={styles.planProvenance}>{rows.map((row) => {
        const sale = referenceFor(row.month);
        const receipt = context.receiptReferences[row.month];
        return <div key={row.month}><dt>{MONTHS[row.month - 1]} {year}</dt>
          <dd>Venta: {sale ? `${MONTHS[row.month - 1]} ${sale.year} · ${format(sale.sales)} MM CLP` : 'Sin referencia histórica'}.</dd>
          <dd>Costo / stock de esa referencia: {format(sale?.cost)} / {format(sale?.closing)} MM CLP.</dd>
          <dd>Ingresos: {receipt ? `${MONTHS[row.month - 1]} ${receipt.year} · ${new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 }).format(receipt.value)} MM CLP` : 'Sin referencia histórica'}.</dd>
          <dd>Escenario: venta {row.salesOrigin}; ingresos {row.receiptsOrigin}. Margen: {row.marginOrigin ?? 'del supuesto general'}.</dd>
        </div>;
      })}</dl>
    </details>

    {completed.length > 0 && <>
      <section className={styles.band} aria-labelledby="planning-stock-chart-title"><div className={styles.sectionHeading}><div><h3 id="planning-stock-chart-title">Stock final planificado · {year}</h3><p>Simulacion mensual en MM CLP</p></div></div><FlowChart rows={completed} kind="stock" interactive /></section>
      <section className={styles.band} aria-labelledby="planning-movement-chart-title"><div className={styles.sectionHeading}><div><h3 id="planning-movement-chart-title">Ingresos previstos y salidas a costo</h3><p>Simulacion mensual en MM CLP</p></div></div><FlowChart rows={completed} kind="movements" interactive /></section>
    </>}
  </div>;
}
