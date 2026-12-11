'use client';

import { useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { MONTHS } from './demo-data';
import { planningChartMonths, planningChartScale, planningChartSegments } from './planning-chart-model';
import type { PlanningChartMetric, PlanningChartMonth } from './planning-chart-model';
import { formatPlanningMoney } from './planning-number-format';
import { usePlanningDisplay } from './planning-display';
import styles from './flujo-inventario-gtc.module.css';

const names = { closing: 'Stock final', receipts: 'Ingresos previstos', cost: 'Salidas a costo' };
const colors = { closing: 'var(--accent)', receipts: 'var(--accent)', cost: 'var(--chart-b)' };
const compact = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 0 });
const abbreviated = new Intl.NumberFormat('es-CL', { notation: 'compact', maximumFractionDigits: 1 });
const axisFormat = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 });
const label = (value: number) => Math.abs(value) >= 10000 ? abbreviated.format(value) : compact.format(value);

function MonthlyChart({ rows, year, kind, historical = false }: { rows: PlanningChartMonth[]; year: number; kind: 'stock' | 'movements'; historical?: boolean }) {
  const metricNames = historical ? { ...names, receipts: 'Ingresos históricos' } : names;
  const headingId = useId();
  const gradientId = useId();
  const valuesId = useId();
  const svgRef = useRef<SVGSVGElement>(null);
  const { moneyDecimals } = usePlanningDisplay();
  const [activeMonth, setActiveMonth] = useState(12);
  const [showValues, setShowValues] = useState(false);
  const metrics: PlanningChartMetric[] = kind === 'stock' ? ['closing'] : ['receipts', 'cost'];
  const hasData = rows.some(row => metrics.some(metric => row[metric] !== null));
  const scale = planningChartScale(rows.flatMap(row => metrics.map(metric => row[metric])));
  const active = rows[activeMonth - 1];
  const left = 82, right = 1100, top = hasData ? 42 : 28, bottom = hasData ? 264 : 62;
  const columnWidth = (right - left) / 12;
  const x = (month: number) => left + (month - 0.5) * columnWidth;
  const y = (value: number) => bottom - (value - scale.minimum) / (scale.maximum - scale.minimum) * (bottom - top);
  const money = (value: number | null) => value === null ? 'Pendiente' : formatPlanningMoney(value, moneyDecimals);
  const segments = planningChartSegments(rows);
  const navigate = (event: KeyboardEvent<SVGRectElement>, month: number) => {
    const next = event.key === 'ArrowRight' ? Math.min(12, month + 1) : event.key === 'ArrowLeft' ? Math.max(1, month - 1)
      : event.key === 'Home' ? 1 : event.key === 'End' ? 12 : month;
    if (next !== month || ['Enter', ' '].includes(event.key)) {
      event.preventDefault(); setActiveMonth(next);
      svgRef.current?.querySelector<SVGRectElement>(`[data-chart-month="${next}"]`)?.focus();
    }
  };
  return <section className={styles.band} aria-labelledby={headingId} data-planning-chart={kind} data-chart-year={year}>
    <div className={styles.sectionHeading}>
      <div><h3 id={headingId}>{historical ? kind === 'stock' ? 'Stock final histórico' : 'Ingresos y salidas a costo históricos' : kind === 'stock' ? 'Stock final proyectado' : 'Ingresos previstos y salidas a costo'} · {year}</h3>
        <p>Enero a diciembre · Millones de pesos chilenos (MM CLP){historical && ' · Hipótesis CLP; períodos incompatibles excluidos'}</p></div>
      <span className={styles.planningChartYear}>{year} · 12 meses</span>
    </div>
    <div className={styles.planningChartCard}>
      <div className={styles.planningChartLegend}>{metrics.map(metric => <span key={metric}><i style={{ background: colors[metric] }} />{metricNames[metric]}</span>)}</div>
      {!hasData && <p className={styles.planningChartEmpty}>Sin valores de {kind === 'stock' ? 'stock final' : 'movimientos'} disponibles para {year}.</p>}
      <div className={styles.planningChartScroll} role="region" aria-label={`Gráfico mensual ${kind === 'stock' ? 'de stock' : 'de movimientos'} ${year}`} tabIndex={0}>
        <svg ref={svgRef} viewBox={`0 0 1120 ${bottom + 48}`} className={styles.planningChartSvg} role="group" aria-label={`Enero a diciembre ${year}, importes en MM CLP`}>
          <defs><linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--accent)" stopOpacity="0.18" /><stop offset="100%" stopColor="var(--accent)" stopOpacity="0.02" /></linearGradient></defs>
          <rect x={x(activeMonth) - columnWidth / 2 + 2} y={top - 24} width={columnWidth - 4} height={bottom - top + 64} rx="8" className={styles.planningChartSelection} />
          {hasData && scale.ticks.map(tick => <g key={tick}>
            <line x1={left} x2={right} y1={y(tick)} y2={y(tick)} className={tick === 0 ? styles.planningChartZero : styles.planningChartGrid} />
            <text x={left - 12} y={y(tick) + 4} textAnchor="end" className={styles.planningChartAxis}>{axisFormat.format(tick)}</text>
          </g>)}
          {kind === 'stock' ? segments.map((segment, index) => {
            const path = segment.map((row, point) => `${point ? 'L' : 'M'} ${x(row.month)} ${y(row.closing!)}`).join(' ');
            return <g key={index}>
              {segment.length > 1 && <path d={`${path} L ${x(segment[segment.length - 1].month)} ${y(0)} L ${x(segment[0].month)} ${y(0)} Z`} fill={`url(#${gradientId})`} />}
              <path d={path} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
              {segment.map(row => <g key={row.month}>
                <circle cx={x(row.month)} cy={y(row.closing!)} r={activeMonth === row.month ? 6 : 4} fill={row.closing! < 0 ? 'var(--danger)' : 'var(--accent)'} stroke="var(--paper)" strokeWidth="2" />
                <text x={x(row.month)} y={y(row.closing!) - 14} textAnchor="middle" className={styles.planningChartValue}>{label(row.closing!)}</text>
              </g>)}
            </g>;
          }) : rows.map(row => <g key={row.month}>{(['receipts', 'cost'] as const).map((metric, index) => {
            const value = row[metric];
            if (value === null) return null;
            const center = x(row.month) + (index === 0 ? -19 : 19);
            return <g key={metric}>
              <rect x={center - 11} y={value === 0 ? y(0) - 1 : Math.min(y(value), y(0))} width="22" height={Math.max(2, Math.abs(y(value) - y(0)))} rx="3" fill={colors[metric]} opacity={activeMonth === row.month ? 1 : 0.8} />
              <text x={center} y={value >= 0 ? y(value) - 9 : y(value) + 17} textAnchor="middle" className={styles.planningChartBarValue} style={{ fill: colors[metric] }}>{label(value)}</text>
            </g>;
          })}</g>)}
          {rows.map(row => <g key={row.month}>
            {metrics.some(metric => row[metric] === null) && <text x={x(row.month)} y={bottom + 16} textAnchor="middle" className={styles.planningChartPending}>—</text>}
            <text x={x(row.month)} y={bottom + 36} textAnchor="middle" className={activeMonth === row.month ? styles.planningChartActiveAxis : styles.planningChartAxis}>{MONTHS[row.month - 1]}</text>
            <rect data-chart-month={row.month} x={x(row.month) - columnWidth / 2} y={top - 24} width={columnWidth} height={bottom - top + 68}
              className={styles.chartHit} role="button" tabIndex={0} aria-pressed={activeMonth === row.month}
              aria-label={`${MONTHS[row.month - 1]} ${year}: ${metrics.map(metric => `${metricNames[metric]} ${money(row[metric])}${row[metric] === null ? '' : ' MM CLP'}`).join('; ')}`}
              onPointerEnter={() => setActiveMonth(row.month)} onPointerDown={() => setActiveMonth(row.month)} onFocus={() => setActiveMonth(row.month)} onKeyDown={event => navigate(event, row.month)} />
          </g>)}
        </svg>
      </div>
      <div className={styles.planningChartReadout} role="status" aria-live="polite" aria-atomic="true">
        <strong>{MONTHS[active.month - 1]} {year}</strong>
        {metrics.map(metric => <div key={metric}><span><i style={{ background: colors[metric] }} />{metricNames[metric]}</span><b>{money(active[metric])}{active[metric] !== null && <small> MM CLP</small>}</b></div>)}
      </div>
      <div className={styles.planningChartFooter}><span>Selecciona un mes para consultar sus valores.</span>
        <button type="button" aria-expanded={showValues} aria-controls={valuesId} onClick={() => setShowValues(current => !current)}>{showValues ? 'Ocultar' : 'Ver'} valores mensuales</button></div>
      {showValues && <div id={valuesId} className={styles.tableScroll}><table className={styles.planningChartTable}>
        <caption className={styles.srOnly}>Valores mensuales {year} en MM CLP</caption>
        <thead><tr><th scope="col">Mes</th>{metrics.map(metric => <th key={metric} scope="col">{metricNames[metric]}</th>)}</tr></thead>
        <tbody>{rows.map(row => <tr key={row.month}><th scope="row">{MONTHS[row.month - 1]} {year}</th>{metrics.map(metric => <td key={metric}>{money(row[metric])}</td>)}</tr>)}</tbody>
      </table></div>}
      {rows.some(row => metrics.some(metric => row[metric] === null)) && <p className={styles.planningChartNote}>— Mes con datos pendientes. Cada indicador muestra los valores disponibles.</p>}
    </div>
  </section>;
}

export function PlanningCharts({ rows, year, historical = false }: { rows: readonly PlanningChartMonth[]; year: number; historical?: boolean }) {
  const calendar = planningChartMonths(rows, year);
  return <div className={styles.panelStack}>
    <MonthlyChart key={`stock-${year}`} rows={calendar} year={year} kind="stock" historical={historical} />
    <MonthlyChart key={`movements-${year}`} rows={calendar} year={year} kind="movements" historical={historical} />
  </div>;
}
