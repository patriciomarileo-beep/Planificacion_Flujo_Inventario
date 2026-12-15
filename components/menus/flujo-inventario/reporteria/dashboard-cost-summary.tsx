'use client';

import { useId } from 'react';
import type { ToolboxSalesResponse } from '@/lib/menus/flujo-inventario/compartido/flujo-inventario-sales';
import { MONTHS } from '../compartido/demo-data';
import { buildDashboardCostSummary, dashboardBudgetCosts } from './dashboard-cost-summary-model';
import type { CostSummaryRow } from './dashboard-cost-summary-model';
import type { CalendarScenarioMonth } from '../compartido/scenario-year';
import { PlanningDecimalsControl, usePlanningDisplay } from '../compartido/planning-display';
import { formatPlanningMoney } from '../compartido/planning-number-format';
import styles from '../compartido/flujo-inventario.module.css';

interface Props {
  year: number;
  rows: CalendarScenarioMonth[];
  previousRows: CalendarScenarioMonth[];
  olderRows: CalendarScenarioMonth[];
  budgetSource: ToolboxSalesResponse | null;
  budgetMonths?: ReadonlyArray<{ year: number; month: number; cost: number | null }>;
}

export function DashboardCostSummary({ year, rows, previousRows, olderRows, budgetSource, budgetMonths }: Props) {
  const headingId = useId(), noteId = useId();
  const { moneyDecimals } = usePlanningDisplay();
  const summary = buildDashboardCostSummary({ year, current: rows, previous: previousRows, older: olderRows,
    budget: budgetMonths ?? dashboardBudgetCosts(budgetSource, year) });
  const columns = [
    { label: String(year), description: `Salidas a costo de Hoja mensual ${year}, incluidas sus ediciones.` },
    { label: String(year - 1), description: `Salidas a costo del calendario ${year - 1}.` },
    { label: `${year} PPTO`, description: `Presupuesto Toolbox ${year}_E: -SUM(VENTA_COSTO), ejecución ${budgetSource?.scenarios.find(item => item.scenario === `${year}_E`)?.executionDate ?? 'no disponible'}.` },
    { label: String(year - 2), description: `Salidas a costo del calendario ${year - 2}.` },
    ...[
      { label: `${year}/${year - 1}`, description: `${year} menos ${year - 1}` },
      { label: `${year}/PPTO`, description: `${year} menos presupuesto ${year}` },
      { label: `${year - 1}/${year - 2}`, description: `${year - 1} menos ${year - 2}` },
    ].flatMap(item => [
      { label: item.label, description: `${item.description}. Diferencia en MM CLP.` },
      { label: 'Acum.', description: `${item.description}. Diferencia acumulada desde enero hasta el cierre del período, en MM CLP.` },
    ]),
  ];
  const renderRow = (row: CostSummaryRow) => <tr key={row.label} data-cost-summary-period={row.month ?? row.label}>
    <th scope="row">{row.month ? MONTHS[row.month - 1] : row.label}</th>
    {row.values.map((value, index) => <td key={index}
      className={[index >= 4 && (index % 2 === 0 ? styles.costSummaryDifference : styles.costSummaryAccumulated),
        index === 0 && styles.costSummaryCurrent, index === 2 && styles.costSummaryBudget,
        index >= 4 && value !== null && (value < 0 ? styles.costSummaryNegative : value > 0 ? styles.costSummaryPositive : undefined)].filter(Boolean).join(' ')}
      data-cost-summary-column={index} data-cost-summary-value={value ?? undefined}
      title={`${columns[index].description} ${value === null ? 'Sin dato: falta al menos un importe del período.'
        : new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 }).format(value) + ' MM CLP.'}`}>
      {value === null ? <span className={styles.financialMissing} aria-label="Sin dato">—</span> : `${index >= 4 && value > 0 ? '+' : ''}${formatPlanningMoney(value, moneyDecimals)}`}
    </td>)}
  </tr>;

  return <section className={styles.dashboardFinancialPanel} aria-labelledby={headingId}>
    <div className={styles.sectionHeading}>
      <div><span className={styles.dashboardEyebrow}>Control de inventario · {year}</span><h3 id={headingId}>Salidas a costo</h3><p>Detalle mensual y trimestral · Diferencias en MM CLP</p></div>
      <PlanningDecimalsControl />
    </div>
    <div className={styles.costSummaryHighlights}>
      {[{ label: `Total anual ${year}`, index: 0 }, { label: `Año anterior · ${year - 1}`, index: 1 }, { label: `Presupuesto · ${year}`, index: 2 }].map(item => {
        const value = summary.annual.values[item.index];
        return <div key={item.index}><span>{item.label}</span><strong>{value === null ? '—' : formatPlanningMoney(value, moneyDecimals)}<small>MM CLP</small></strong></div>;
      })}
    </div>
    <div className={styles.costSummaryScroll} role="region" aria-label="Resumen comparativo de Salidas a costo" tabIndex={0}>
      <table className={styles.costSummaryTable} aria-describedby={noteId}>
        <caption className={styles.srOnly}>Salidas a costo</caption>
        <thead><tr className={styles.costSummaryGroups}>
          <th scope="col" rowSpan={2} className={styles.costSummaryPeriod}>Mes / período</th>
          <th scope="colgroup" colSpan={4}>Salidas a costo · MM CLP</th>
          <th scope="colgroup" colSpan={2}>{year} vs. {year - 1}</th>
          <th scope="colgroup" colSpan={2}>{year} vs. PPTO</th>
          <th scope="colgroup" colSpan={2}>{year - 1} vs. {year - 2}</th>
        </tr><tr>{columns.map((column, index) =>
          <th key={index} scope="col" title={column.description} className={[index >= 4 && index % 2 === 0 && styles.costSummaryDifference, index === 0 && styles.costSummaryCurrent, index === 2 && styles.costSummaryBudget].filter(Boolean).join(' ')}>{column.label}</th>)}
        </tr></thead>
        <tbody>{summary.months.map(renderRow)}</tbody>
        <tbody className={styles.costSummaryAnnual}>{renderRow(summary.annual)}</tbody>
        <tbody className={styles.costSummaryQuarters}>{summary.quarters.map(renderRow)}</tbody>
      </table>
    </div>
    <details className={styles.dashboardMethodology}><summary>Cómo leer las diferencias y acumulados</summary><p id={noteId} className={styles.planFootnote}>Las diferencias son importes, no porcentajes. Acum. suma desde enero hasta el cierre del mes o trimestre.
      {' '}El año {year} utiliza las Salidas a costo de la Hoja mensual; las comparaciones usan el calendario de cada año.
      {' '}PPTO proviene exclusivamente de Toolbox {year}_E. — indica un importe pendiente; si falta un mes, su total y acumulado quedan pendientes.</p></details>
  </section>;
}
