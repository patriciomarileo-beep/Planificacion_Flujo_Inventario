'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { InventoryMonth } from './demo-data';
import { MONTHS } from './demo-data';
import styles from './flujo-inventario-gtc.module.css';

interface FlowChartProps {
  rows: InventoryMonth[];
  kind: 'stock' | 'movements';
  interactive?: boolean;
}

const format = (value: number) => new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }).format(value);

export function FlowChart({ rows, kind, interactive = false }: FlowChartProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const tooltipId = useId();
  const [activeMonth, setActiveMonth] = useState<number | null>(null);
  const [tooltipPosition, setTooltipPosition] = useState<{ left: number; top: number } | null>(null);

  const left = 56;
  const right = 762;
  const top = 22;
  const bottom = 198;
  const plotWidth = right - left;
  const values = kind === 'stock' ? rows.map((row) => row.closing) : rows.flatMap((row) => [row.receipts, row.cost]);
  const upper = Math.max(20, Math.ceil(Math.max(...values, 0) / 20) * 20);
  const lower = Math.min(0, Math.floor(Math.min(...values, 0) / 20) * 20);
  const y = (value: number) => bottom - ((value - lower) / (upper - lower)) * (bottom - top);
  const x = (month: number) => left + ((month - 0.5) / 12) * plotWidth;
  const line = rows.map((row, index) => `${index === 0 || row.month !== rows[index - 1].month + 1 ? 'M' : 'L'} ${x(row.month)} ${y(row.closing)}`).join(' ');
  const title = kind === 'stock' ? 'Evolución mensual del stock final' : 'Ingresos y salidas a costo por mes';
  const activeRow = interactive ? rows.find((row) => row.month === activeMonth) : undefined;
  const anchorX = activeRow ? x(activeRow.month) : 0;
  const anchorY = activeRow ? (kind === 'stock' ? y(activeRow.closing) : Math.min(y(activeRow.receipts), y(activeRow.cost))) : 0;

  useLayoutEffect(() => {
    if (!activeRow) return;
    const updatePosition = () => {
      const wrap = wrapRef.current;
      const svg = svgRef.current;
      const tooltip = tooltipRef.current;
      const matrix = svg?.getScreenCTM();
      if (!wrap || !tooltip || !matrix) return;
      const point = new DOMPoint(anchorX, anchorY).matrixTransform(matrix);
      const bounds = wrap.getBoundingClientRect();
      const tooltipBounds = tooltip.getBoundingClientRect();
      const left = Math.max(8, Math.min(point.x - bounds.left - tooltipBounds.width / 2, bounds.width - tooltipBounds.width - 8));
      const above = point.y - bounds.top - tooltipBounds.height - 12;
      const below = point.y - bounds.top + 12;
      const top = Math.max(8, Math.min(above >= 8 ? above : below, bounds.height - tooltipBounds.height - 8));
      setTooltipPosition({ left, top });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    return () => window.removeEventListener('resize', updatePosition);
  }, [activeRow, anchorX, anchorY]);

  useEffect(() => {
    if (!activeRow) return;
    const dismissOutside = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setActiveMonth(null);
    };
    document.addEventListener('pointerdown', dismissOutside);
    return () => document.removeEventListener('pointerdown', dismissOutside);
  }, [activeRow]);

  if (rows.length === 0) return null;

  const activate = (month: number) => {
    setActiveMonth(month);
  };
  const dismiss = (pointerType: string) => {
    if (pointerType !== 'touch') setActiveMonth(null);
  };

  return (
    <div ref={wrapRef} className={styles.chartWrap} onPointerDown={(event) => {
      if (interactive && event.target instanceof Element && !event.target.closest('[data-chart-hit]')) setActiveMonth(null);
    }}>
      {kind === 'movements' && (
        <div className={styles.legend}><span><i className={styles.receiptKey} />Ingresos</span><span><i className={styles.costKey} />Salidas a costo</span></div>
      )}
      <svg ref={svgRef} className={styles.chart} viewBox="0 0 780 240" role={interactive ? 'group' : 'img'} aria-label={`${title}, valores en millones de pesos chilenos`}>
        {[0, 0.5, 1].map((step) => {
          const value = lower + (upper - lower) * step;
          return <g key={step}><line x1={left} x2={right} y1={y(value)} y2={y(value)} className={styles.gridLine} /><text x={left - 10} y={y(value) + 4} textAnchor="end" className={styles.axisText}>{Math.round(value)}</text></g>;
        })}
        {MONTHS.map((month, index) => <text key={month} x={x(index + 1)} y={224} textAnchor="middle" className={styles.axisText}>{month}</text>)}
        {kind === 'stock' ? (
          <>
            <path d={line} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinejoin="round" />
            {rows.map((row) => interactive ? <g key={row.month}>
              <circle cx={x(row.month)} cy={y(row.closing)} r="4" fill="var(--accent)" />
              <circle data-chart-hit cx={x(row.month)} cy={y(row.closing)} r="14" className={styles.chartHit}
                role="button" tabIndex={0} aria-label={`${MONTHS[row.month - 1]} ${row.year}: stock final ${format(row.closing)} MM CLP`}
                aria-describedby={activeMonth === row.month ? tooltipId : undefined}
                onPointerEnter={() => activate(row.month)} onPointerLeave={(event) => dismiss(event.pointerType)}
                onPointerDown={() => activate(row.month)} onFocus={() => activate(row.month)} onBlur={() => setActiveMonth(null)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') setActiveMonth(null);
                  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activate(row.month); }
                }} />
            </g> : <circle key={row.month} cx={x(row.month)} cy={y(row.closing)} r="4" fill="var(--accent)"><title>{`${MONTHS[row.month - 1]}: ${row.closing.toLocaleString('es-CL')} MM CLP`}</title></circle>)}
          </>
        ) : rows.map((row) => {
          const groupWidth = plotWidth / 12;
          const barWidth = Math.min(17, groupWidth * 0.24);
          return <g key={row.month}>
            <rect x={x(row.month) - barWidth - 2} y={y(row.receipts)} width={barWidth} height={Math.max(0, y(0) - y(row.receipts))} fill="var(--accent)">{!interactive && <title>{`${MONTHS[row.month - 1]} ingresos: ${row.receipts.toLocaleString('es-CL')} MM CLP`}</title>}</rect>
            <rect x={x(row.month) + 2} y={y(row.cost)} width={barWidth} height={Math.max(0, y(0) - y(row.cost))} fill="var(--chart-b)">{!interactive && <title>{`${MONTHS[row.month - 1]} salidas: ${row.cost.toLocaleString('es-CL')} MM CLP`}</title>}</rect>
            {interactive && <rect data-chart-hit x={x(row.month) - groupWidth / 2} y={top} width={groupWidth} height={bottom - top}
              className={styles.chartHit} role="button" tabIndex={0}
              aria-label={`${MONTHS[row.month - 1]} ${row.year}: ingresos ${format(row.receipts)} MM CLP; salidas a costo ${format(row.cost)} MM CLP`}
              aria-describedby={activeMonth === row.month ? tooltipId : undefined}
              onPointerEnter={() => activate(row.month)} onPointerLeave={(event) => dismiss(event.pointerType)}
              onPointerDown={() => activate(row.month)} onFocus={() => activate(row.month)} onBlur={() => setActiveMonth(null)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setActiveMonth(null);
                if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activate(row.month); }
              }} />}
          </g>;
        })}
      </svg>
      {activeRow && <div ref={tooltipRef} id={tooltipId} role="tooltip" className={styles.chartTooltip}
        style={tooltipPosition ?? { visibility: 'hidden' }}>
        <strong>{MONTHS[activeRow.month - 1]} {activeRow.year}</strong>
        {kind === 'stock' ? <>
          <div className={styles.chartTooltipValue}><span>Stock final</span><b>{format(activeRow.closing)} MM CLP</b></div>
          <p>Valor del inventario al finalizar este mes.</p>
        </> : <>
          <div className={styles.chartTooltipValue}><span><i className={styles.receiptKey} />Ingresos</span><b>{format(activeRow.receipts)} MM CLP</b></div>
          <div className={styles.chartTooltipValue}><span><i className={styles.costKey} />Salidas a costo</span><b>{format(activeRow.cost)} MM CLP</b></div>
          <p>Ingresos: mercadería recibida durante el mes.</p>
          <p>Salidas a costo: costo de la mercadería que salió durante el mes.</p>
        </>}
      </div>}
    </div>
  );
}
