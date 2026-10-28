'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';
import { Calculator, LockKeyhole, Pencil, RotateCcw, TriangleAlert } from 'lucide-react';
import type { InventoryMonth } from './demo-data';
import { MONTHS } from './demo-data';
import { FlowChart } from './flow-chart';
import { historicalMargin, salesFromVariation, summarizePlan, variationFromSales } from './planning-model';
import { calculateInventoryDays } from './inventory-target-model';
import type { ProjectionContext, ScenarioMonth } from './projection-model';
import styles from './inventory-flow.module.css';

interface PlanningSheetProps {
  year: number;
  rows: ScenarioMonth[];
  scenarioMonths: ScenarioMonth[];
  completed: InventoryMonth[];
  history: InventoryMonth[];
  context: ProjectionContext;
  monthlySales: Record<string, string>;
  monthlyMargins: Record<string, string>;
  receipts: Record<string, string>;
  adjustments: Record<string, string>;
  onSalesChange: (key: string, value: string) => void;
  onMarginChange: (key: string, value: string) => void;
  onReceiptChange: (key: string, value: string) => void;
  onAdjustmentChange: (key: string, value: string) => void;
  onResetMonth: (key: string) => void;
  inventoryTarget?: ReactNode;
}

const format = (value: number | null | undefined) => value === null || value === undefined || !Number.isFinite(value)
  ? 'Pendiente' : new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }).format(value);
const inputSuggestion = (value: number | null) => value === null ? '' : Number(value.toFixed(2));

interface EditableCellProps {
  label: string;
  value: string | number;
  origin: string;
  min?: number;
  max?: number;
  exactValue?: number | null;
  onChange: (value: string) => void;
}

function EditableCell({ label, value, origin, min, max, exactValue, onChange }: EditableCellProps) {
  const number = String(value).trim() === '' ? Number.NaN : Number(value);
  const invalid = !Number.isFinite(number) || (min !== undefined && number < min) || (max !== undefined && number > max);
  return <td className={styles.planEditable}>
    <input type="number" step="any" inputMode="decimal" lang="es-CL" aria-label={label}
      aria-invalid={invalid} min={min} max={max} value={value} placeholder="Pendiente"
      onChange={(event) => onChange(event.target.value)} />
    <small title={exactValue === null || exactValue === undefined ? undefined : `${new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 }).format(exactValue)} MM CLP`}>{invalid ? 'Pendiente: valor válido requerido' : origin}</small>
  </td>;
}

export function PlanningSheet(props: PlanningSheetProps) {
  const { year, rows, scenarioMonths, completed, history, context, monthlySales, monthlyMargins, receipts, adjustments,
    onSalesChange, onMarginChange, onReceiptChange, onAdjustmentChange, onResetMonth, inventoryTarget } = props;
  const [variationDrafts, setVariationDrafts] = useState<Record<string, string>>({});
  const summary = summarizePlan(rows, year);
  const referenceFor = (month: number) => {
    const reference = context.salesReferences[month];
    return reference ? history.find((row) => row.year === reference.year && row.month === month) : undefined;
  };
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

  return <div className={styles.panelStack}>
    <section aria-label={`Resumen de planificacion ${year}`} className={styles.kpiGrid}>
      {kpis.map((kpi) => <div key={kpi.label} className={styles.kpi}>
        <span className={styles.kpiLabel}>{kpi.label}</span>
        <strong>{format(kpi.value)} {kpi.value !== null && <small>{kpi.unit}</small>}</strong>
        <span className={styles.kpiDetail}>{kpi.value === null ? 'Información insuficiente' : kpi.detail ?? `Simulación ${year}`}</span>
      </div>)}
    </section>

    {inventoryTarget}
    <section className={styles.band} aria-labelledby="planning-matrix-title">
      <div className={styles.sectionHeading}><div><h3 id="planning-matrix-title">Hoja mensual {year}</h3><p>MM CLP; porcentajes y días según la fila. Todos los meses de este año son simulados.</p></div></div>
      <div className={styles.planLegend} aria-label="Estados de la hoja">
        <span><LockKeyhole size={14} />Histórico de referencia</span><span><Pencil size={14} />Supuesto editable</span>
        <span><Calculator size={14} />Valor calculado</span><span><TriangleAlert size={14} />Pendiente de validar</span>
      </div>
      <div className={styles.planScroll} tabIndex={0} role="region" aria-label={`Hoja mensual editable ${year}`}>
        <table className={styles.planTable}>
          <caption className={styles.srOnly}>Plan comercial y flujo de inventario. Importes en MM CLP; porcentajes y días según la fila.</caption>
          <colgroup><col className={styles.planConceptColumn} />{rows.map((row) => <col key={row.month} />)}</colgroup>
          <thead><tr><th scope="col">Concepto / unidad</th>{rows.map((row) => {
            const key = `${row.year}-${row.month}`;
            const edited = [monthlySales, monthlyMargins, receipts, adjustments].some((values) => values[key] !== undefined);
            return <th scope="col" key={key}><div className={styles.planMonthHeading}><span>{MONTHS[row.month - 1]} {row.year}</span>
              <button type="button" title={`Restaurar sugerencias ${MONTHS[row.month - 1]} ${row.year}`}
                aria-label={`Restaurar mes ${MONTHS[row.month - 1]} ${row.year}`} disabled={!edited}
                onClick={() => { onResetMonth(key); forgetDraft(key); }}><RotateCcw size={14} /></button></div></th>;
          })}</tr></thead>
          <tbody>
            <tr className={styles.planGroup}><th scope="row">PLAN COMERCIAL</th><td colSpan={12}>Supuestos de venta y margen</td></tr>
            <tr><th scope="row">Venta neta proyectada<small><Pencil size={12} /> Monto editable</small></th>{rows.map((row) => {
              const key = `${row.year}-${row.month}`;
              return <EditableCell key={key} label={`${label('Venta neta', row)} en MM CLP`} min={0}
                value={monthlySales[key] ?? row.sales ?? ''} origin={monthlySales[key] !== undefined ? 'Manual mensual' : `Sugerida: ${row.salesOrigin}`}
                onChange={(value) => { forgetDraft(key); onSalesChange(key, value); }} />;
            })}</tr>
            <tr><th scope="row">Variación frente a referencia<small><Pencil size={12} /> % sobre venta histórica</small></th>{rows.map((row) => {
              const key = `${row.year}-${row.month}`;
              const reference = context.salesReferences[row.month];
              const variation = variationFromSales(reference?.value, row.sales);
              return <td key={key} className={styles.planEditable}>
                <input type="number" step="any" min={-100} inputMode="decimal"
                  aria-label={`${label('Variacion de venta', row)} en porcentaje`} disabled={!reference}
                  value={variationDrafts[key] ?? variation ?? ''} placeholder="Sin referencia"
                  aria-invalid={reference !== undefined && variation === null}
                  onBlur={() => forgetDraft(key)} onChange={(event) => {
                    const raw = event.target.value;
                    setVariationDrafts((current) => ({ ...current, [key]: raw }));
                    const sales = salesFromVariation(reference?.value, raw.trim() === '' ? null : Number(raw));
                    onSalesChange(key, sales === null ? '' : String(sales));
                  }} />
                <small>{reference ? `${MONTHS[row.month - 1]} ${reference.year}: ${format(reference.value)} MM` : 'Sin base; ingresar monto'}</small>
              </td>;
            })}</tr>
            <tr><th scope="row">Margen estimado<small><Pencil size={12} /> % provisional</small></th>{rows.map((row) => {
              const key = `${row.year}-${row.month}`;
              return <EditableCell key={key} label={`${label('Margen estimado', row)} en porcentaje`} min={0} max={100}
                value={monthlyMargins[key] ?? row.margin ?? ''} origin={monthlyMargins[key] !== undefined ? 'Manual mensual' : 'Supuesto general'}
                onChange={(value) => onMarginChange(key, value)} />;
            })}</tr>
            <tr className={styles.planGroup}><th scope="row">FLUJO DE INVENTARIO</th><td colSpan={12}>Cierre = apertura + ingresos + ajustes - salidas a costo</td></tr>
            <tr><th scope="row">Stock inicial<small><Calculator size={12} /> Cierre del mes anterior</small></th>{rows.map((row) => <td key={row.month}>{format(row.opening)}</td>)}</tr>
            <tr><th scope="row">Ingresos previstos<small><Pencil size={12} /> Mercadería por recibir</small></th>{rows.map((row) => {
              const key = `${row.year}-${row.month}`;
              return <EditableCell key={key} label={`${label('Ingresos previstos', row)} en MM CLP`} min={0}
                value={receipts[key] ?? inputSuggestion(row.receipts)} origin={row.receiptsOrigin} exactValue={row.receipts}
                onChange={(value) => onReceiptChange(key, value)} />;
            })}</tr>
            <tr><th scope="row">Ajustes previstos<small><Pencil size={12} /> Hipótesis inicial 0</small></th>{rows.map((row) => {
              const key = `${row.year}-${row.month}`;
              return <EditableCell key={key} label={`${label('Ajustes previstos', row)} en MM CLP`}
                value={adjustments[key] ?? '0'} origin={adjustments[key] === undefined ? 'Hipótesis 0' : 'Manual mensual'}
                onChange={(value) => onAdjustmentChange(key, value)} />;
            })}</tr>
            <tr><th scope="row">Salidas a costo<small><Calculator size={12} /> Venta x (1 - margen / 100)</small></th>{rows.map((row) => <td key={row.month}>{format(row.cost)}</td>)}</tr>
            <tr className={styles.planClosing}><th scope="row">Stock final proyectado<small><Calculator size={12} /> Saldo mensual</small></th>{rows.map((row) => <td key={row.month} className={row.closing !== null && row.closing < 0 ? styles.planNegative : undefined}>
              {format(row.closing)}{row.closing !== null && row.closing < 0 && <small>Stock negativo</small>}
              {row.missing.length > 0 && <small>Pendiente: {row.missing.join(', ')}</small>}
            </td>)}</tr>
            <tr className={styles.planDays}><th scope="row">Días de inventario estimados<small><Calculator size={12} /> Provisional · validar con Hugo</small></th>{rows.map((row) => {
              const indicator = calculateInventoryDays(scenarioMonths, row.year, row.month);
              const first = indicator.reference[0];
              const last = indicator.reference[5];
              const description = [
                'Indicador provisional, pendiente de validación financiera con Hugo.',
                `Cierre: ${MONTHS[row.month - 1]} ${row.year}; stock final: ${format(indicator.closing)} MM CLP.`,
                `Ventana posterior: ${MONTHS[first.month - 1]} ${first.year}–${MONTHS[last.month - 1]} ${last.year}.`,
                `Costo proyectado total: ${format(indicator.totalCost)} MM CLP.`,
                `Costo diario: ${indicator.dailyCost === null ? 'Pendiente' : new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 }).format(indicator.dailyCost)} MM CLP/día (costo total / 180).`,
                'Días estimados = stock final / costo diario.', ...indicator.errors,
              ].join('\n');
              return <td key={row.month}><span tabIndex={0} className={styles.planDaysValue}
                data-testid={`inventory-days-${row.year}-${row.month}`} title={description}
                aria-label={`${MONTHS[row.month - 1]} ${row.year}: ${format(indicator.currentDays)}${indicator.currentDays === null ? '' : ' días'}. ${description}`}>
                {format(indicator.currentDays)}{indicator.currentDays !== null && ' días'}
              </span></td>;
            })}</tr>
          </tbody>
        </table>
      </div>
      <p className={styles.planFootnote}>Margen y costo son hipótesis simplificadas del prototipo. Los ingresos estiman recepciones de mercadería; no equivalen a OTB ni a órdenes de compra.</p>
    </section>

    <details className={styles.projectionReferences}>
      <summary>Referencias históricas mensuales de BigQuery · Solo lectura</summary>
      <p>Referencias candidatas, sujetas a completitud y posibles fallbacks de venta. El año puede variar por mes y por concepto.</p>
      <div className={styles.tableScroll}><table className={`${styles.table} ${styles.planReferenceTable}`}>
        <thead><tr><th>Referencia / MM CLP</th>{rows.map((row) => <th key={row.month}>{MONTHS[row.month - 1]}</th>)}</tr></thead>
        <tbody>
          <tr><th scope="row">Origen venta / costo / stock</th>{rows.map((row) => <td key={row.month}>{referenceFor(row.month)?.year ?? 'Pendiente'}</td>)}</tr>
          <tr><th scope="row">Venta neta histórica</th>{rows.map((row) => <td key={row.month}>{format(referenceFor(row.month)?.sales)}</td>)}</tr>
          <tr><th scope="row">Costo histórico</th>{rows.map((row) => <td key={row.month}>{format(referenceFor(row.month)?.cost)}</td>)}</tr>
          <tr><th scope="row">Margen referencial %</th>{rows.map((row) => { const reference = referenceFor(row.month); return <td key={row.month}>{format(historicalMargin(reference?.sales, reference?.cost))}</td>; })}</tr>
          <tr><th scope="row">Stock final histórico</th>{rows.map((row) => <td key={row.month}>{format(referenceFor(row.month)?.closing)}</td>)}</tr>
          <tr><th scope="row">Ingresos históricos</th>{rows.map((row) => { const reference = context.receiptReferences[row.month]; return <td key={row.month}>{format(reference?.value)}<small className={styles.scenarioSource}>{reference ? `${MONTHS[row.month - 1]} ${reference.year}` : 'Sin referencia'}</small></td>; })}</tr>
        </tbody>
      </table></div>
    </details>

    {completed.length > 0 && <>
      <section className={styles.band} aria-labelledby="planning-stock-chart-title"><div className={styles.sectionHeading}><div><h3 id="planning-stock-chart-title">Stock final planificado · {year}</h3><p>Simulacion mensual en MM CLP</p></div></div><FlowChart rows={completed} kind="stock" interactive /></section>
      <section className={styles.band} aria-labelledby="planning-movement-chart-title"><div className={styles.sectionHeading}><div><h3 id="planning-movement-chart-title">Ingresos previstos y salidas a costo</h3><p>Simulacion mensual en MM CLP</p></div></div><FlowChart rows={completed} kind="movements" interactive /></section>
    </>}
  </div>;
}
