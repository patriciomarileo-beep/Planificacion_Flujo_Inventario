'use client';

import { useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { MONTHS } from './demo-data';
import type { PlanningChartMonth } from './planning-chart-model';
import { planningChartScale } from './planning-chart-model';
import { usePlanningDisplay } from './planning-display';
import { formatPlanningMoney } from './planning-number-format';
import styles from './flujo-inventario.module.css';

const currentColor = '#526584', previousColor = '#8f929c';
const label = (value: number | null) => value === null ? '—' : new Intl.NumberFormat('es-CL', { maximumFractionDigits: 0 }).format(value);

export interface ComparisonChartMonth { month: number; value: number | null }

export function MonthlyComparisonChart({ rows, previousRows, year, kind }: {
  rows: ComparisonChartMonth[]; previousRows: ComparisonChartMonth[]; year: number; kind: 'stock' | 'financial-days';
}) {
  const headingId = useId(), valuesId = useId();
  const svgRef = useRef<SVGSVGElement>(null);
  const [activeMonth, setActiveMonth] = useState(1);
  const [showValues, setShowValues] = useState(false);
  const { moneyDecimals } = usePlanningDisplay();
  const hasData = [...rows, ...previousRows].some(row => row.value !== null);
  const scale = planningChartScale([...rows, ...previousRows].map(row => row.value));
  const title = kind === 'stock' ? 'Stock final proyectado' : 'Días Financieros';
  const unit = kind === 'stock' ? 'MM CLP' : 'días';
  const left = 16, right = 624, top = 34, bottom = hasData ? 270 : 80;
  const columnWidth = (right - left) / 12, barWidth = columnWidth * 0.78;
  const x = (month: number) => left + (month - 0.5) * columnWidth;
  const y = (value: number) => bottom - (value - scale.minimum) / (scale.maximum - scale.minimum) * (bottom - top);
  const format = (value: number | null) => value === null ? 'Sin dato' : kind === 'financial-days' ? label(value) : formatPlanningMoney(value, moneyDecimals);
  const active = rows[activeMonth - 1], previous = previousRows[activeMonth - 1];
  const navigate = (event: KeyboardEvent<SVGRectElement>, month: number) => {
    const next = event.key === 'ArrowRight' ? Math.min(12, month + 1) : event.key === 'ArrowLeft' ? Math.max(1, month - 1)
      : event.key === 'Home' ? 1 : event.key === 'End' ? 12 : month;
    if (['ArrowRight', 'ArrowLeft', 'Home', 'End', 'Enter', ' '].includes(event.key)) {
      event.preventDefault(); setActiveMonth(next);
      svgRef.current?.querySelector<SVGRectElement>(`[data-chart-month="${next}"]`)?.focus();
    }
  };
  return <section className={styles.band} aria-labelledby={headingId} data-planning-chart={kind} data-chart-year={year}>
    <div className={styles.sectionHeading}>
      <div><h3 id={headingId}>{title} · {year}</h3><p>Comparación mensual con {year - 1} · {unit}</p></div>
    </div>
    <div className={styles.stockComparisonCard}>
      <div className={styles.stockComparisonHeading}>
        <span>{kind === 'stock' ? 'Inventario (MM CLP)' : 'Días Financieros (días)'}</span>
        <div className={styles.stockComparisonLegend} aria-label="Años comparados">
          <span><i style={{ background: currentColor }} />{year}</span><span><i style={{ background: previousColor }} />{year - 1}</span>
        </div>
      </div>
      {!hasData && <p className={styles.planningChartEmpty}>Sin valores de {kind === 'stock' ? 'stock final' : 'Días Financieros'} disponibles para {year} y {year - 1}.</p>}
      <div className={styles.planningChartScroll} role="region" aria-label={`${title} mensual ${year} y ${year - 1}`} tabIndex={0}>
        <svg ref={svgRef} viewBox={`0 0 640 ${bottom + 48}`} className={styles.stockComparisonSvg} role="group" aria-label={`${kind === 'stock' ? 'Stock final' : title} en ${unit}. Columnas superpuestas de ${year} y ${year - 1}.`}>
          <line x1={left} x2={right} y1={y(0)} y2={y(0)} className={styles.stockComparisonBaseline} />
          {rows.map((row, index) => {
            const current = row.value, prior = previousRows[index].value;
            const zero = y(0), priorHeight = prior === null ? 0 : Math.abs(y(prior) - zero);
            const barX = x(row.month) - barWidth / 2;
            // Transparency reveals the shared area. A narrow blue edge also remains visible
            // when the previous year's bar is taller or the two values are identical.
            const priorInset = current !== null && prior !== null ? 2 : 0;
            const priorLabelY = prior !== null && prior < 0 ? zero + Math.min(Math.max(priorHeight / 2, 15), 20)
              : zero - Math.min(Math.max(priorHeight / 2, 12), 18);
            const currentLabelY = current !== null && current < 0 ? Math.max(y(current), y(Math.min(prior ?? 0, 0))) + 20
              : Math.min(y(Math.max(current ?? 0, prior ?? 0)) - 13, priorLabelY - 24);
            const priorLabel = label(prior), badgeWidth = Math.min(columnWidth - 4, Math.max(28, priorLabel.length * 7 + 12));
            const description = `${MONTHS[row.month - 1]}: ${year} ${format(current)}; ${year - 1} ${format(prior)}. ${unit}`;
            return <g key={row.month}>
              <title>{description}</title>
              {current !== null && <rect data-stock-year={kind === 'stock' ? year : undefined} data-stock-month={kind === 'stock' ? row.month : undefined} data-stock-value={kind === 'stock' ? current : undefined}
                data-comparison-year={year} data-comparison-month={row.month} data-comparison-value={current}
                x={barX} y={current === 0 ? zero - 1 : Math.min(y(current), zero)}
                width={barWidth} height={Math.max(2, Math.abs(y(current) - zero))} fill={currentColor} />}
              {prior !== null && <rect data-stock-year={kind === 'stock' ? year - 1 : undefined} data-stock-month={kind === 'stock' ? row.month : undefined} data-stock-value={kind === 'stock' ? prior : undefined}
                data-comparison-year={year - 1} data-comparison-month={row.month} data-comparison-value={prior}
                x={barX + priorInset} y={prior === 0 ? zero - 1 : Math.min(y(prior), zero)}
                width={barWidth - priorInset * 2} height={Math.max(2, priorHeight)} fill={previousColor} fillOpacity={0.55} />}
              <text x={x(row.month)} y={currentLabelY} textAnchor="middle" className={styles.stockComparisonCurrentValue}>{label(current)}</text>
              <rect x={x(row.month) - badgeWidth / 2} y={priorLabelY - 14} width={badgeWidth} height={22} fill="#8f929c" />
              <text x={x(row.month)} y={priorLabelY + 2} textAnchor="middle" className={styles.stockComparisonPreviousValue}>{priorLabel}</text>
              <text x={x(row.month)} y={bottom + 32} textAnchor="middle" className={styles.stockComparisonMonth}>{MONTHS[row.month - 1]}</text>
              <rect data-chart-month={row.month} x={x(row.month) - columnWidth / 2} y={8} width={columnWidth} height={bottom + 36}
                className={styles.chartHit} role="button" tabIndex={activeMonth === row.month ? 0 : -1} aria-pressed={activeMonth === row.month} aria-label={description}
                onPointerEnter={() => setActiveMonth(row.month)} onPointerDown={() => setActiveMonth(row.month)}
                onFocus={() => setActiveMonth(row.month)} onKeyDown={event => navigate(event, row.month)} />
            </g>;
          })}
        </svg>
      </div>
      <div className={styles.stockComparisonReadout} role="status" aria-live="polite" aria-atomic="true">
        <strong>{MONTHS[activeMonth - 1]}</strong><span>{year}: <b>{format(active.value)}</b></span><span>{year - 1}: <b>{format(previous.value)}</b></span><span>{unit}</span>
      </div>
      <div className={styles.planningChartFooter}><span>Selecciona un mes para consultar ambos años.</span>
        <button type="button" aria-expanded={showValues} aria-controls={valuesId} onClick={() => setShowValues(current => !current)}>{showValues ? 'Ocultar' : 'Ver'} valores mensuales</button>
      </div>
      {showValues && <div id={valuesId} className={styles.tableScroll}><table className={styles.planningChartTable}>
        <caption className={styles.srOnly}>{title} mensual en {unit}, {year} y {year - 1}</caption>
        <thead><tr><th scope="col">Mes</th><th scope="col">{year}</th><th scope="col">{year - 1}</th></tr></thead>
        <tbody>{rows.map((row, index) => <tr key={row.month}><th scope="row">{MONTHS[row.month - 1]}</th><td>{format(row.value)}</td><td>{format(previousRows[index].value)}</td></tr>)}</tbody>
      </table></div>}
      {[...rows, ...previousRows].some(row => row.value === null) && <p className={styles.planningChartNote}>— Sin dato para ese mes y año.</p>}
    </div>
  </section>;
}

export function StockComparisonChart({ rows, previousRows, year }: {
  rows: PlanningChartMonth[]; previousRows: PlanningChartMonth[]; year: number;
}) {
  return <MonthlyComparisonChart kind="stock" year={year}
    rows={rows.map(row => ({ month: row.month, value: row.closing }))}
    previousRows={previousRows.map(row => ({ month: row.month, value: row.closing }))} />;
}
