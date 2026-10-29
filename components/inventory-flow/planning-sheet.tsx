'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';
import type { InventoryBudget, SalesSource } from '@/lib/inventory-budget';
import { Calculator, LockKeyhole, Pencil, RotateCcw, TriangleAlert } from 'lucide-react';
import type { InventoryMonth } from './demo-data';
import { MONTHS } from './demo-data';
import { FlowChart } from './flow-chart';
import { availableHistoricalYears, salesFromVariation, summarizePlan, variationFromSales } from './planning-model';
import { PlanningCell } from './planning-cell';
import { PlanningHistoryRows } from './planning-history-rows';
import { ToolboxReferenceRow } from './toolbox-reference-row';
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
  const availableYears = availableHistoricalYears(history);
  const visibleYears = availableYears.filter((historicalYear) => comparisonYears.includes(historicalYear));
  const usesToolbox = salesSource === 'toolbox' && year === 2027;
  const historicalRows = (indicator: 'sales' | 'margin' | 'receipts' | 'cost' | 'closing', concept: string) => (
    <PlanningHistoryRows years={visibleYears} months={rows.map((row) => row.month)} history={history} indicator={indicator} label={concept} />
  );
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
      <div className={styles.sectionHeading}><div><h3 id="planning-matrix-title">Hoja mensual {year}</h3><p>Plan simulado · MM CLP, % o días según la fila.</p></div></div>
      <fieldset className={styles.planComparisons}>
        <legend>Comparar con históricos</legend>
        <div>{availableYears.map((historicalYear) => <label key={historicalYear}>
          <input type="checkbox" checked={visibleYears.includes(historicalYear)}
            onChange={(event) => onComparisonYearsChange(event.target.checked
              ? [...comparisonYears, historicalYear] : comparisonYears.filter((value) => value !== historicalYear))} />
          {historicalYear}
        </label>)}{availableYears.length === 0 && <span>Sin años históricos disponibles para comparar.</span>}
          <label className={styles.toolboxComparison}><input type="checkbox" checked={showToolboxReference}
            disabled={!budget || budget.availability === 'missing'} onChange={(event) => onToolboxReferenceChange(event.target.checked)} />2027_E — Toolbox</label>
          <label><input type="checkbox" checked={showToolboxMarginReference} disabled={!budget || budget.availability === 'missing'}
            onChange={(event) => onToolboxMarginReferenceChange(event.target.checked)} />Margen comercial 2027_E — Toolbox</label>
        </div>
        <p>Solo comparación visual. Históricos y estimado Toolbox son referencias de solo lectura; mostrarlos no cambia la base activa ni sus supuestos.</p>
      </fieldset>
      <div className={styles.planLegend} aria-label="Estados de la hoja">
        <span><LockKeyhole size={14} />Histórico de referencia</span><span><Pencil size={14} />Supuesto editable</span>
        <span><Calculator size={14} />Valor calculado</span><span><TriangleAlert size={14} />Pendiente de validar</span>
        <span>• Modificación manual</span><span>Clic o Tab para editar · Procedencia al consultar la celda</span>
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
            <tr className={styles.planSales}><th scope="row">Venta neta proyectada<small><Pencil size={12} /> MM CLP · Editable</small></th>{rows.map((row) => {
              const key = `${row.year}-${row.month}`;
              return <PlanningCell key={key} label={`${label('Venta neta', row)} en MM CLP`} min={0} manual={monthlySales[key] !== undefined}
                value={monthlySales[key] ?? row.sales ?? ''} origin={monthlySales[key] !== undefined ? 'Manual mensual' : `Sugerida: ${row.salesOrigin}`}
                exactValue={row.sales}
                onChange={(value) => { forgetDraft(key); onSalesChange(key, value); }} />;
            })}</tr>
            {showToolboxReference && <ToolboxReferenceRow budget={budget} months={rows.map((row) => row.month)} />}
            {historicalRows('sales', 'Venta neta')}
            <tr><th scope="row">{usesToolbox ? 'Variación frente a Toolbox 2027_E' : 'Variación frente a referencia'}<small><Pencil size={12} /> {usesToolbox ? '% sobre estimado Toolbox' : '% sobre venta histórica'}</small></th>{rows.map((row) => {
              const key = `${row.year}-${row.month}`;
              const toolboxMonth = budget?.rows.find((item) => item.month === row.month);
              const usableToolbox = toolboxMonth && (toolboxMonth.status === 'available' || toolboxMonth.status === 'zero') && toolboxMonth.sales !== null;
              const reference = usesToolbox ? usableToolbox ? { year: 2027, value: toolboxMonth.sales! } : undefined : context.salesReferences[row.month];
              const zeroBase = reference?.value === 0;
              const variation = variationFromSales(reference?.value, row.sales);
              return <PlanningCell key={key} label={`${label('Variacion de venta', row)} en porcentaje`} min={-100}
                  disabled={!reference || zeroBase} manual={monthlySales[key] !== undefined}
                  value={variationDrafts[key] ?? variation ?? ''} placeholder={zeroBase ? 'No calculable' : reference ? 'Pendiente' : 'Sin referencia'}
                  origin={zeroBase ? 'No calculable: el estimado de referencia es cero. Ingrese la venta por monto.' : reference
                    ? `Variación respecto de ${usesToolbox ? 'Toolbox 2027_E' : `histórico ${reference.year}`} ${MONTHS[row.month - 1]}: ${format(reference.value)} MM CLP${usesToolbox ? '; estimado provisional, no OP' : '; puede incluir fallback histórico'}`
                    : 'Sin base disponible; ingresar la venta por monto'}
                  onBlur={() => forgetDraft(key)} onChange={(raw) => {
                    setVariationDrafts((current) => ({ ...current, [key]: raw }));
                    const sales = salesFromVariation(reference?.value, raw.trim() === '' ? null : Number(raw));
                    onSalesChange(key, sales === null ? '' : String(sales));
                  }} />;
            })}</tr>
            <tr><th scope="row">Margen estimado<small><Pencil size={12} /> % provisional</small></th>{rows.map((row) => {
              const key = `${row.year}-${row.month}`;
              return <PlanningCell key={key} label={`${label('Margen estimado', row)} en porcentaje`} min={0} max={100} manual={monthlyMargins[key] !== undefined}
                value={monthlyMargins[key] ?? row.margin ?? ''} origin={row.marginOrigin ?? 'Supuesto general'}
                placeholder={usesToolbox && monthlyMargins[key] === undefined && row.margin === null ? 'No calculable' : 'Pendiente'}
                onRestore={monthlyMargins[key] !== undefined ? () => onResetMargin(key) : undefined}
                restoreLabel={`${label('Restaurar margen sugerido', row)}`}
                onChange={(value) => onMarginChange(key, value)} />;
            })}</tr>
            {showToolboxMarginReference && <ToolboxReferenceRow budget={budget} months={rows.map((row) => row.month)} kind="margin" />}
            {historicalRows('margin', 'Margen referencial')}
            <tr className={styles.planGroup}><th scope="row">FLUJO DE INVENTARIO</th><td colSpan={12}>Cierre = apertura + ingresos + ajustes - salidas a costo</td></tr>
            <tr><th scope="row">Stock inicial<small><Calculator size={12} /> Cierre del mes anterior</small></th>{rows.map((row) => <td key={row.month}>{format(row.opening)}</td>)}</tr>
            <tr><th scope="row">Ingresos previstos<small><Pencil size={12} /> Mercadería por recibir</small></th>{rows.map((row) => {
              const key = `${row.year}-${row.month}`;
              return <PlanningCell key={key} label={`${label('Ingresos previstos', row)} en MM CLP`} min={0} manual={receipts[key] !== undefined}
                value={receipts[key] ?? inputSuggestion(row.receipts)} origin={row.receiptsOrigin} exactValue={row.receipts}
                onChange={(value) => onReceiptChange(key, value)} />;
            })}</tr>
            {historicalRows('receipts', 'Ingresos de mercadería')}
            <tr><th scope="row">Ajustes previstos<small><Pencil size={12} /> Hipótesis inicial 0</small></th>{rows.map((row) => {
              const key = `${row.year}-${row.month}`;
              return <PlanningCell key={key} label={`${label('Ajustes previstos', row)} en MM CLP`} manual={adjustments[key] !== undefined}
                value={adjustments[key] ?? '0'} origin={adjustments[key] === undefined ? 'Hipótesis 0' : 'Manual mensual'}
                onChange={(value) => onAdjustmentChange(key, value)} />;
            })}</tr>
            <tr><th scope="row">Salidas a costo<small><Calculator size={12} /> Venta x (1 - margen / 100)</small></th>{rows.map((row) => <td key={row.month}>{format(row.cost)}</td>)}</tr>
            {historicalRows('cost', 'Salidas a costo')}
            <tr className={styles.planClosing}><th scope="row">Stock final proyectado<small><Calculator size={12} /> Saldo mensual</small></th>{rows.map((row) => <td key={row.month} className={row.closing !== null && row.closing < 0 ? styles.planNegative : undefined}>
              {format(row.closing)}{row.closing !== null && row.closing < 0 && <small>Stock negativo</small>}
              {row.missing.length > 0 && <small>Pendiente: {row.missing.join(', ')}</small>}
            </td>)}</tr>
            {historicalRows('closing', 'Stock final')}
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
      <p className={styles.planFootnote}>Margen y costo son hipótesis simplificadas. Ingresos no equivale a OTB. «Sin dato» no significa cero; «No comparable» indica una referencia no utilizable. Los días provisionales no se comparan con DIAS_FINAN ni DIAS_COBERT.</p>
    </section>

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
