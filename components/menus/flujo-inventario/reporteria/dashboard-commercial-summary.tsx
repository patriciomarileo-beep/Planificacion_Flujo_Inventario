'use client';

import { useId } from 'react';
import { accountingMarginPeriod } from '@/lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import type { AccountingMarginResponse } from '@/lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import { ArrowDownRight, ArrowUpRight, CalendarRange, ChartNoAxesCombined, Layers3, MoveHorizontal } from 'lucide-react';
import { MONTHS } from '../compartido/demo-data';
import { buildDashboardCommercialSummary } from './dashboard-commercial-summary-model';
import type { CommercialSummaryRow } from './dashboard-commercial-summary-model';
import type { MonthlySheetCommercialData } from '../compartido/monthly-sheet-commercial-data';
import { PlanningDecimalsControl, usePlanningDisplay } from '../compartido/planning-display';
import { formatPlanningMargin, formatPlanningMoney } from '../compartido/planning-number-format';
import styles from '../compartido/flujo-inventario.module.css';

interface Props {
  data: MonthlySheetCommercialData;
  accountingMargin?: AccountingMarginResponse | null;
  cutoffMonth: number;
}

const winterMonths = [1, 2, 3, 4, 5, 6];
const summerMonths = [7, 8, 9, 10, 11, 12];
const variationFormat = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 0, signDisplay: 'exceptZero' });

export function DashboardCommercialSummary({ data, cutoffMonth, accountingMargin }: Props) {
  const { year } = data;
  const headingId = useId(), scrollHintId = useId();
  const { moneyDecimals } = usePlanningDisplay();
  const summary = buildDashboardCommercialSummary({ ...data, cutoffMonth, winterMonths, summerMonths });
  const annualAccountingMargin = accountingMarginPeriod(accountingMargin, year,
    data.current.filter(row => row.year === year).map(row => ({ month: row.month, value: row.sales })));
  const executionDate = data.budgetExecutionDate ?? 'no disponible';
  const columns = [
    { label: `${year}`, detail: 'Proyectado', description: `Hoja mensual ${year}, incluidas sus ediciones.` },
    { label: `${year - 1}`, detail: 'Año anterior', description: `Hoja mensual ${year - 1}.` },
    { label: `PPTO ${year}`, detail: 'Presupuesto', description: `Referencia PPTO ${year} de Hoja mensual, ejecución ${executionDate}.` },
    { label: `${year - 2}`, detail: 'Histórico', description: `Hoja mensual ${year - 2}.` },
    { label: `${year} / ${year - 1}`, detail: 'vs. año anterior', description: `Variación de venta: (${year} / ${year - 1} − 1) × 100.` },
    { label: `${year} / PPTO`, detail: 'vs. presupuesto', description: `Variación de venta: (${year} / PPTO ${year} − 1) × 100.` },
    { label: `${year - 1} / ${year - 2}`, detail: 'Histórica', description: `Variación de venta: (${year - 1} / ${year - 2} − 1) × 100.` },
  ];
  const groups = [
    { id: 'annual', title: 'Visión anual', subtitle: 'Venta y rentabilidad estimada', icon: ChartNoAxesCombined, rows: summary.annual,
      period: 'Enero–diciembre. Fórmula Rockford: SUMAPRODUCTO(Margen Estimado % mensual; Venta Neta Proyectada mensual) / venta anual.' },
    { id: 'progress', title: 'Acumulado y saldo del año', subtitle: 'Venta neta proyectada · YTD / YTG', icon: CalendarRange, rows: summary.progress,
      period: `YTD: suma de enero hasta ${cutoffMonth ? MONTHS[cutoffMonth - 1] : 'sin meses cerrados'}. YTG: venta anual menos YTD, equivalente a los meses restantes cuando el año está completo.` },
    { id: 'seasons', title: 'Venta por temporada', subtitle: 'Distribución semestral de la venta', icon: Layers3, rows: summary.seasons,
      period: 'Inv.: enero–junio. Ver.: julio–diciembre del mismo año calendario.' },
  ];
  const rowLabels: Record<string, { label: string; detail: string }> = {
    'annual-sales': { label: 'Venta neta proyectada', detail: 'Enero–diciembre · MM CLP' },
    'annual-margin': { label: 'Margen estimado', detail: 'Ponderado por venta · %' },
    ytd: { label: 'YTD · Acumulado', detail: cutoffMonth ? `Ene–${MONTHS[cutoffMonth - 1]} · MM CLP` : 'Sin meses cerrados · MM CLP' },
    ytg: { label: 'YTG · Saldo del año', detail: cutoffMonth < 12 ? `${MONTHS[cutoffMonth]}–Dic · MM CLP` : 'Sin meses pendientes · MM CLP' },
    winter: { label: 'Invierno', detail: 'Enero–junio · MM CLP' },
    summer: { label: 'Verano', detail: 'Julio–diciembre · MM CLP' },
  };
  const renderRow = (row: CommercialSummaryRow, period: string) => <tr key={row.id} data-commercial-summary-row={row.id}>
    <th scope="row" title={period}><span>{rowLabels[row.id].label}</span><small>{rowLabels[row.id].detail}</small></th>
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

  const headline = (row: CommercialSummaryRow) => {
    const isAccountingMargin = row.id === 'annual-margin';
    const value = isAccountingMargin ? annualAccountingMargin.value : row.values[0];
    const label = row.id === 'annual-sales' ? 'Venta neta proyectada' : isAccountingMargin ? 'Margen contable del año' : row.label;
    const period = isAccountingMargin ? `Importe contable / venta · ${annualAccountingMargin.count}/12 meses` : `Enero–diciembre ${year}`;
    return <div key={row.id} className={styles.commercialHeadline}
      data-accounting-margin-kpi={isAccountingMargin ? 'reporting' : undefined}
      data-accounting-margin-value={isAccountingMargin ? value ?? undefined : undefined}>
      <span>{label}</span>
      <strong>{value === null ? '—' : row.unit === 'margin' ? formatPlanningMargin(value) : formatPlanningMoney(value, moneyDecimals)}
        <small>{row.unit === 'margin' ? '%' : 'MM CLP'}</small>
      </strong>
      <span className={styles.commercialHeadlinePeriod}>{value === null ? 'Sin dato · ' : ''}{period}</span>
    </div>;
  };

  return <section className={styles.commercialSummarySection} aria-labelledby={headingId}>
    <div className={styles.sectionHeading}>
      <div><span className={styles.dashboardEyebrow}>Desempeño comercial · {year}</span><h3 id={headingId}>Venta neta proyectada y rentabilidad</h3><p>Hoja mensual · Venta en MM CLP · Variaciones en %</p></div>
      <div className={styles.commercialSummaryControls}>
        <span className={styles.commercialSummaryCutoff} title="Corte fijo en junio, según la pestaña Rockford. El mismo corte se aplica a todos los años y al presupuesto comparado.">
          Corte YTD: <strong>{cutoffMonth ? MONTHS[cutoffMonth - 1] : 'Sin meses cerrados'}</strong>
        </span>
        <PlanningDecimalsControl />
      </div>
    </div>
    <div className={styles.commercialSummaryCard}>
        <div className={styles.commercialHeadlines} aria-label={`Indicadores anuales ${year}`}>
          {summary.annual.map(headline)}
            {[{ label: `vs. ${year - 1}`, index: 4 }, { label: 'vs. PPTO', index: 5 }].map(item => {
              const value = summary.annual[0].values[item.index];
              const TrendIcon = value !== null && value < 0 ? ArrowDownRight : ArrowUpRight;
              return <div key={item.index} className={`${styles.commercialHeadline} ${styles.commercialHeadlineVariance}`}><span>Variación de venta {item.label}</span><strong className={value === null || value === 0 ? styles.financialVarianceNeutral : value < 0 ? styles.commercialSummaryNegative : styles.commercialSummaryPositive}>
                {value !== null && value !== 0 && <TrendIcon size={20} aria-hidden="true" />}
                {value === null ? '—' : `${variationFormat.format(value)}%`}
              </strong><span className={styles.commercialHeadlinePeriod}>Comparación anual</span></div>;
            })}
        </div>
        <p id={scrollHintId} className={styles.commercialScrollHint}><MoveHorizontal size={15} aria-hidden="true" />Desliza la tabla para ver todas las comparaciones</p>
        <div className={styles.commercialSummaryScroll} role="region" aria-label="Comparativo comercial anual, acumulado y por temporada" aria-describedby={scrollHintId} tabIndex={0}>
        <table className={styles.commercialSummaryTable} data-commercial-summary="consolidated">
          <caption className={styles.srOnly}>Comparativo comercial {year}: visión anual, acumulado y saldo del año, y venta por temporada. Importes en MM CLP; margen y variaciones en porcentaje.</caption>
          <colgroup><col className={styles.commercialIndicatorColumn} /></colgroup><colgroup span={4} /><colgroup span={3} />
          <thead><tr className={styles.commercialTableGroups}><th scope="col" rowSpan={2}>Indicador / período</th><th scope="colgroup" colSpan={4}>Valores comparados</th><th scope="colgroup" colSpan={3}>Variación de venta · %</th></tr>
          <tr>{columns.map((column, index) => <th key={column.label} scope="col" title={column.description} className={index === 0 ? styles.commercialSummaryCurrent : index === 2 ? styles.commercialSummaryBudget : undefined}><span>{column.label}</span><small>{column.detail}</small></th>)}
          </tr></thead>
          {groups.map(group => <tbody key={group.id} aria-labelledby={`${headingId}-${group.id}`} data-commercial-summary-group={group.id}>
            <tr className={styles.commercialSectionRow}><th colSpan={8} id={`${headingId}-${group.id}`} scope="rowgroup">
              <div className={styles.commercialSectionHeading}><group.icon size={16} strokeWidth={1.8} aria-hidden="true" /><span>{group.title}</span><small>{group.subtitle}</small></div>
            </th></tr>
            {group.rows.map(row => renderRow(row, group.period))}
          </tbody>)}
        </table>
        </div>
    </div>
  </section>;
}
