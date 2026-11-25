'use client';

import { useId } from 'react';
import { ArrowUpRight, CalendarRange, ChartNoAxesCombined, Layers3 } from 'lucide-react';
import { MONTHS } from '../compartido/demo-data';
import { buildDashboardCommercialSummary } from './dashboard-commercial-summary-model';
import type { CommercialSummaryRow } from './dashboard-commercial-summary-model';
import type { MonthlySheetCommercialData } from '../compartido/monthly-sheet-commercial-data';
import { PlanningDecimalsControl, usePlanningDisplay } from '../compartido/planning-display';
import { formatPlanningMargin, formatPlanningMoney } from '../compartido/planning-number-format';
import styles from '../compartido/flujo-inventario.module.css';

interface Props {
  data: MonthlySheetCommercialData;
  cutoffMonth: number;
}

const winterMonths = [1, 2, 3, 4, 5, 6];
const summerMonths = [7, 8, 9, 10, 11, 12];
const variationFormat = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 0, signDisplay: 'exceptZero' });

export function DashboardCommercialSummary({ data, cutoffMonth }: Props) {
  const { year } = data;
  const headingId = useId(), noteId = useId();
  const { moneyDecimals } = usePlanningDisplay();
  const summary = buildDashboardCommercialSummary({ ...data, cutoffMonth, winterMonths, summerMonths });
  const shortYear = (value: number) => String(value).slice(-2);
  const current = shortYear(year), previous = shortYear(year - 1), older = shortYear(year - 2);
  const executionDate = data.budgetExecutionDate ?? 'no disponible';
  const columns = [
    { label: current, description: `Hoja mensual ${year}, incluidas sus ediciones.` },
    { label: previous, description: `Hoja mensual ${year - 1}.` },
    { label: `${current}Ppto`, description: `Referencia PPTO ${year} de Hoja mensual, ejecución ${executionDate}.` },
    { label: older, description: `Hoja mensual ${year - 2}.` },
    { label: `${current}/${previous}`, description: `Variación de venta: (${year} / ${year - 1} − 1) × 100.` },
    { label: `${current}/${current}P`, description: `Variación de venta: (${year} / PPTO ${year} − 1) × 100.` },
    { label: `${previous}/${older}`, description: `Variación de venta: (${year - 1} / ${year - 2} − 1) × 100.` },
  ];
  const groups = [
    { id: 'annual', title: 'Visión anual', subtitle: 'Venta y rentabilidad estimada', icon: ChartNoAxesCombined, header: 'Indicador', rows: summary.annual,
      period: 'Enero–diciembre. Fórmula Rockford: SUMAPRODUCTO(Margen Estimado % mensual; Venta Neta Proyectada mensual) / venta anual.' },
    { id: 'progress', title: 'Acumulado y saldo del año', subtitle: 'Venta neta proyectada · YTD / YTG', icon: CalendarRange, header: 'Período', rows: summary.progress,
      period: `YTD: suma de enero hasta ${cutoffMonth ? MONTHS[cutoffMonth - 1] : 'sin meses cerrados'}. YTG: venta anual menos YTD, equivalente a los meses restantes cuando el año está completo.` },
    { id: 'seasons', title: 'Venta por temporada', subtitle: 'Distribución semestral de la venta', icon: Layers3, header: 'Período', rows: summary.seasons,
      period: 'Inv.: enero–junio. Ver.: julio–diciembre del mismo año calendario.' },
  ];
  const renderRow = (row: CommercialSummaryRow, period: string) => <tr key={row.id} data-commercial-summary-row={row.id}>
    <th scope="row" title={row.unit === 'margin' ? 'Margen Estimado %' : row.label === 'Venta' ? 'Venta Neta Proyectada' : period}>{row.label}</th>
    {row.values.map((value, index) => {
      const notApplicable = row.unit === 'margin' && index >= 4;
      const variation = index >= 4;
      const text = value === null ? '—' : variation ? `${variationFormat.format(value)}%`
        : row.unit === 'margin' ? formatPlanningMargin(value) : formatPlanningMoney(value, moneyDecimals);
      return <td key={index} data-commercial-summary-column={index} data-commercial-summary-value={value ?? undefined}
        className={index === 0 ? styles.commercialSummaryCurrent : index === 2 ? styles.commercialSummaryBudget : undefined}
        aria-label={notApplicable ? 'No aplica' : undefined}
        title={notApplicable ? 'No se comparan porcentajes de margen en estas columnas.'
          : `${columns[index].description} ${period} ${value === null ? 'Sin dato o base de comparación cero.'
            : new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 }).format(value) + (variation || row.unit === 'margin' ? ' %.' : ' MM CLP.')}`}>
        {notApplicable ? '' : variation && value !== null ? <span className={`${styles.financialVariance} ${value < 0 ? styles.commercialSummaryNegative : value > 0 ? styles.commercialSummaryPositive : styles.financialVarianceNeutral}`}>{text}</span>
          : value === null ? <span className={styles.financialMissing} aria-label="Sin dato">{text}</span> : text}
      </td>;
    })}
  </tr>;

  const headline = (row: CommercialSummaryRow, group: string) => {
    const value = row.values[0];
    const label = row.id === 'annual-sales' ? 'Venta neta proyectada' : row.id === 'annual-margin' ? 'Margen estimado' : row.label;
    const period = group === 'annual' ? row.unit === 'margin' ? 'Ponderado por venta' : 'Enero – diciembre'
      : row.id === 'ytd' || row.id === 'winter' ? 'Enero – junio' : 'Julio – diciembre';
    return <div key={row.id} className={styles.commercialHeadline}>
      <span>{label}</span>
      <strong>{value === null ? '—' : row.unit === 'margin' ? formatPlanningMargin(value) : formatPlanningMoney(value, moneyDecimals)}
        <small>{row.unit === 'margin' ? '%' : 'MM CLP'}</small>
      </strong>
      <span className={styles.commercialHeadlinePeriod}>{value === null ? 'Sin dato · ' : ''}{period}</span>
    </div>;
  };

  return <section className={styles.commercialSummarySection} aria-labelledby={headingId}>
    <div className={styles.sectionHeading}>
      <div><span className={styles.dashboardEyebrow}>Desempeño comercial · {year}</span><h3 id={headingId}>Venta neta proyectada y margen estimado</h3><p>Hoja mensual · Venta en MM CLP · Variaciones en %</p></div>
      <div className={styles.commercialSummaryControls}>
        <span className={styles.commercialSummaryCutoff} title="Corte fijo en junio, según la pestaña Rockford. El mismo corte se aplica a todos los años y al presupuesto comparado.">
          Corte YTD: <strong>{cutoffMonth ? MONTHS[cutoffMonth - 1] : 'Sin meses cerrados'}</strong>
        </span>
        <PlanningDecimalsControl />
      </div>
    </div>
    <div className={styles.commercialSummaryGrid}>
      {groups.map(group => <article key={group.id} className={`${styles.commercialSummaryCard} ${group.id === 'annual' ? styles.commercialSummaryAnnualCard : ''}`} aria-labelledby={`${headingId}-${group.id}`}>
        <div className={styles.commercialCardHeading}>
          <span className={styles.commercialCardIcon}><group.icon size={19} strokeWidth={1.8} aria-hidden="true" /></span>
          <div><h4 id={`${headingId}-${group.id}`}>{group.title}</h4><p>{group.subtitle}</p></div>
          <span className={styles.commercialCardYear}>{year}</span>
        </div>
        <div className={styles.commercialHeadlines}>
          {group.rows.map(row => headline(row, group.id))}
          {group.id === 'annual' && <div className={styles.commercialAnnualComparisons}>
            {[{ label: `vs. ${year - 1}`, index: 4 }, { label: 'vs. PPTO', index: 5 }].map(item => {
              const value = summary.annual[0].values[item.index];
              return <div key={item.index}><span>Variación de venta {item.label}</span><strong className={value === null || value === 0 ? styles.financialVarianceNeutral : value < 0 ? styles.commercialSummaryNegative : styles.commercialSummaryPositive}>
                {value !== null && value !== 0 && <ArrowUpRight size={18} aria-hidden="true" className={value < 0 ? styles.financialArrowDown : undefined} />}
                {value === null ? '—' : `${variationFormat.format(value)}%`}
              </strong></div>;
            })}
          </div>}
        </div>
        <div className={styles.commercialSummaryScroll} role="region" aria-label={group.title} tabIndex={0}>
        <table className={styles.commercialSummaryTable} aria-describedby={noteId} data-commercial-summary={group.id}>
          <caption className={styles.srOnly}>{group.title}</caption>
          <thead><tr className={styles.commercialTableGroups}><th scope="col" rowSpan={2}>{group.header}</th><th scope="colgroup" colSpan={4}>Valores · {group.id === 'annual' ? 'MM CLP / %' : 'MM CLP'}</th><th scope="colgroup" colSpan={3}>Variación de venta · %</th></tr>
          <tr>{columns.map((column, index) => <th key={column.label} scope="col" title={column.description} className={index === 0 ? styles.commercialSummaryCurrent : index === 2 ? styles.commercialSummaryBudget : undefined}>{column.label}</th>)}
          </tr></thead>
          <tbody>{group.rows.map(row => renderRow(row, group.period))}</tbody>
        </table>
        </div>
      </article>)}
    </div>
    <details className={styles.dashboardMethodology}><summary>Períodos y criterios de cálculo</summary><p id={noteId} className={styles.planFootnote}>Fórmulas de referencia: pestaña Rockford. YTD acumula enero–junio, con corte fijo en junio. YTG = venta anual − YTD, equivalente a julio–diciembre cuando el año está completo. Se compara el mismo período en los cuatro escenarios.
      {' '}Inv.: enero–junio. Ver.: julio–diciembre. PPTO utiliza {year}_E del año seleccionado.
      {' '}Margen anual = suma de (Margen Estimado % mensual × venta mensual) / venta anual. — indica falta de datos o una base de comparación cero.</p></details>
  </section>;
}
