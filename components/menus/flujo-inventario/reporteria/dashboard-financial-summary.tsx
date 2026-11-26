'use client';

import { useId } from 'react';
import { buildDashboardFinancialSummary } from './dashboard-financial-summary-model';
import type { FinancialSummaryMonth } from './dashboard-financial-summary-model';
import styles from '../compartido/flujo-inventario.module.css';

const daysFormat = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 0 });
const rotationFormat = new Intl.NumberFormat('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export function DashboardFinancialSummary(props: { year: number; current: readonly FinancialSummaryMonth[]; previous: readonly FinancialSummaryMonth[]; older: readonly FinancialSummaryMonth[] }) {
  const headingId = useId(), noteId = useId(), summary = buildDashboardFinancialSummary(props);
  const format = (value: number | null, unit: 'days' | 'turnover') => value === null ? '—' : unit === 'days' ? daysFormat.format(value) : `${rotationFormat.format(value)}×`;
  return <section className={styles.dashboardFinancialPanel} aria-labelledby={headingId}>
    <div className={styles.sectionHeading}><div><span className={styles.dashboardEyebrow}>Eficiencia del inventario · {props.year}</span><h3 id={headingId}>Días financieros · Resumen</h3><p>Promedios, cierres y rotación · Hoja mensual</p></div><span className={styles.commercialSummaryCutoff}>Comparación de tres años</span></div>
    <div className={styles.costSummaryHighlights}>
      {[{ label: 'Promedio anual', value: summary.rows[2].values[2], unit: 'days' as const }, { label: 'Cierre de diciembre', value: summary.rows[2].values[5], unit: 'days' as const }, { label: 'Rotación del promedio anual', value: summary.rows[3].values[2], unit: 'turnover' as const }].map(item => <div key={item.label}><span>{item.label} · {props.year}</span><strong>{format(item.value, item.unit)}<small>{item.unit === 'days' ? 'días' : 'veces / año'}</small></strong></div>)}
    </div>
    <div className={styles.costSummaryScroll} role="region" aria-label="Promedio y cierre de días financieros por año" tabIndex={0}>
      <table className={styles.financialPeriodTable} aria-describedby={noteId} data-financial-period-summary>
        <caption className={styles.srOnly}>Días financieros y rotación de {props.year - 2} a {props.year}</caption>
        <thead><tr><th scope="col" rowSpan={2}>Días fin.</th><th scope="colgroup" colSpan={3}>Promedio</th><th scope="colgroup" colSpan={3}>Últ. mes · Cierre del período</th></tr><tr>{[...summary.years, ...summary.years].map((year, index) => <th key={index} scope="col">{year}</th>)}</tr></thead>
        <tbody>{summary.rows.map(row => <tr key={row.label} data-financial-summary-row={row.label}>
          <th scope="row">{row.label}</th>{row.values.map((value, index) => {
            const completeness = row.completeness[index], partial = index < 3 && completeness.count > 0 && completeness.count < completeness.expected;
            return <td key={index} data-financial-summary-column={index} data-financial-summary-value={value ?? undefined}
              title={`${row.unit === 'turnover' ? 'Rotación = 365 / días anuales, sin redondeo previo.' : index < 3 ? 'Promedio aritmético de los días mensuales disponibles.' : row.label === 'Inv.' ? 'Cierre de junio.' : 'Cierre de diciembre.'} ${partial ? `${completeness.count}/${completeness.expected} meses disponibles.` : ''}`}>
              {format(value, row.unit)}{partial && <small className={styles.financialPartial}>{completeness.count}/{completeness.expected} meses</small>}
            </td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
    <details className={styles.dashboardMethodology}><summary>Fórmulas de días financieros y rotación</summary><p id={noteId} className={styles.planFootnote}>Fórmulas de la pestaña Rockford: Inv. promedia enero–junio y toma el cierre de junio; Ver. promedia julio–diciembre y toma el cierre de diciembre. Anual promedia enero–diciembre y reutiliza el cierre de diciembre. Rotación = 365 / días anuales, para promedio y cierre. Los días mensuales se calculan con los mismos datos y fórmula del gráfico del Dashboard y de Hoja mensual.
      {' '}Cada año comparado utiliza su calendario de Hoja mensual, con los ingresos automáticos y cambios guardados disponibles. TODAS suma los saldos y costos por clase antes de calcular los días; no suma ni promedia los días de las clases. Los promedios ignoran meses sin dato como PROMEDIO de Excel; un indicador de meses identifica los períodos incompletos. Un cierre faltante o una base cero de rotación se muestra con —. Se calcula con la precisión de origen.</p></details>
  </section>;
}
