'use client';

import { useId } from 'react';
import { Info } from 'lucide-react';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { JointReplenishment } from './intermediate-replenishment';
import type { ReceiptScenarioAnchor } from './intermediate-receipt-anchor';
import { replenishmentIncomeOverview } from './intermediate-replenishment-presentation';
import styles from './flujo-inventario-gtc.module.css';

const money = new Intl.NumberFormat('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const exact = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 9 });
const percent = new Intl.NumberFormat('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const months = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const help = {
  general: 'Mercadería valorizada a costo contemplada por el escenario general. Puede provenir de una referencia histórica, un plan o una edición; no acredita recepción física.',
  assigned: 'Parte del ingreso general atribuida provisionalmente a Género/Tipo. Incluye atribuciones numéricas de grupos que puedan terminar no viables.',
  residual: 'Parte del ingreso general todavía sin atribuir. No es inventario físico sobrante ni pertenece automáticamente a los grupos pendientes.',
  minimum: 'Ingreso atribuido para cubrir el consumo del mes después de arrastrar el stock disponible. Se recalcula cada mes.',
  additional: 'Ingreso atribuido para alcanzar la cobertura futura del escenario. Reduce las necesidades posteriores; no representa una recepción confirmada.',
};
type Overview = NonNullable<ReturnType<typeof replenishmentIncomeOverview>>;
type Proportions = Pick<Overview['months'][number], 'general' | 'assigned' | 'residual' | 'minimumAssigned' | 'additionalAssigned'
  | 'assignedPercent' | 'residualPercent' | 'minimumPercent' | 'additionalPercent'>;

function Hint({ label, text }: { label: string; text: string }) {
  const id = useId();
  return <span className={styles.incomeSummaryHint} tabIndex={0} aria-label={'Ayuda: ' + label} aria-describedby={id}>
    <Info size={12} aria-hidden="true" /><span role="tooltip" id={id}>{text}</span>
  </span>;
}
function Amount({ value, field }: { value: string | null; field: string }) {
  return <span data-income-value={field} data-value={value ?? undefined}
    title={value === null ? 'Importe pendiente o incompatible; no equivale a cero.' : exact.format(Number(value)) + ' MM$ a costo'}>
    {value === null ? <span aria-label="Importe no disponible">—</span> : money.format(Number(value))}
  </span>;
}
function Percentage({ value }: { value: number | null }) {
  return <span data-income-percent data-value={value ?? undefined}>{value === null ? 'No calculable' : percent.format(value) + ' %'}</span>;
}
function Proportion({ amounts, label, global = false }: { amounts: Proportions; label: string; global?: boolean }) {
  const splitAvailable = amounts.minimumPercent !== null && amounts.additionalPercent !== null;
  const parts = global && !splitAvailable
    ? [{ kind: 'assigned', value: amounts.assignedPercent }, { kind: 'residual', value: amounts.residualPercent }]
    : [{ kind: 'minimum', value: amounts.minimumPercent }, { kind: 'additional', value: amounts.additionalPercent }, { kind: 'residual', value: amounts.residualPercent }];
  const valid = parts.every(p => p.value !== null);
  const description = valid ? global
    ? percent.format(amounts.assignedPercent!) + ' % distribuido; ' + percent.format(amounts.residualPercent!) + ' % sin distribuir.'
    : 'Mínimo ' + exact.format(Number(amounts.minimumAssigned)) + '; adicional ' + exact.format(Number(amounts.additionalAssigned))
      + '; sin distribuir ' + exact.format(Number(amounts.residual)) + ' MM$.'
    : amounts.general === '0' ? 'Porcentaje no aplicable: ingreso general cero.' : 'Proporción pendiente: falta un importe o desglose conciliado.';
  return <div className={styles.incomeOverviewBar} data-income-proportion={global ? 'global' : 'monthly'} data-unknown={!valid || undefined}
    role={global && valid ? 'meter' : 'img'} aria-label={label + '. ' + description}
    aria-valuemin={global && valid ? 0 : undefined} aria-valuemax={global && valid ? 100 : undefined}
    aria-valuenow={global && valid ? amounts.assignedPercent! : undefined} aria-valuetext={global && valid ? description : undefined}>
    {valid && parts.map(p => <span key={p.kind} className={styles.incomeOverviewSegment} data-income-category={p.kind}
      data-percent={p.value!} aria-hidden="true" style={{ width: p.value! + '%' }} />)}
  </div>;
}
function Legend() {
  return <ul className={styles.incomeOverviewLegend} aria-label="Categorías de distribución">
    {([['minimum', 'Mínimo atribuido'], ['additional', 'Adicional por cobertura'], ['residual', 'Sin distribuir']] as const).map(([kind, label]) =>
      <li key={kind}><span className={styles.incomeOverviewDot} data-income-category={kind} aria-hidden="true" />{label}</li>)}
  </ul>;
}
interface Props { distribution: JointReplenishment | null; scope: GtcHistoryFilters; anchor?: ReceiptScenarioAnchor | null }
/** Presents one existing joint result. No fetching, allocation, scenario state or persistence. */
export function ReplenishmentIncomeSummary({ distribution, scope, anchor }: Props) {
  const heading = useId(), chartHeading = useId();
  const summary = replenishmentIncomeOverview(distribution, scope, anchor);
  if (!summary) return null;
  const totals = summary.totals;
  const periodLabel = months[summary.period.startMonth - 1] + '–' + months[summary.period.endMonth - 1].toLocaleLowerCase('es-CL') + ' ' + summary.year;
  const coverage = summary.coverageDays > 0 ? summary.coverageDays + ' días · referencia técnica provisional' : 'Sin cobertura adicional';
  const totalLabel = totals.state === 'complete' ? 'Total del período' : totals.state === 'partial'
    ? 'Subtotal parcial · ' + totals.includedMonths.length + '/' + summary.period.expectedMonths + ' meses conciliados' : 'Período pendiente';
  return <section className={styles.incomeSummary} aria-labelledby={heading} data-income-distribution data-income-scenario={summary.scenario}>
    <header className={styles.incomeSummaryHeader}>
      <div><h4 id={heading}>Distribución de ingresos</h4>
        <p>{summary.brand} / {summary.className} / {summary.year} · Alcance general Marca/Clase</p>
        <p>{periodLabel} · {coverage}</p>
      </div>
      <span className={styles.incomeSummaryScenario}>Provisional · Aprobación financiera pendiente</span>
    </header>
    <p className={styles.incomeOverviewSource} data-income-source>{summary.sourceLabel}</p>
    <p className={styles.incomeSummaryCoverage}>
      Simulación {summary.completeCostGroups < summary.totalGroups ? 'parcial' : 'con cobertura comercial completa'}: {summary.completeCostGroups}/{summary.totalGroups} grupos con costos futuros completos.
      {' '}Ajustes cero supuestos · Sin guardado. La cobertura no es una política aprobada.
    </p>

    <div className={styles.incomeOverviewTotals} data-income-period-state={totals.state}>
      <p className={styles.incomeOverviewPeriod}>{totalLabel} · Importes en MM$ a costo</p>
      <dl className={styles.incomeOverviewMetrics}>
        <div><dt>Ingresos generales previstos <Hint label="Ingreso previsto" text={help.general} /></dt><dd><Amount value={totals.general} field="period-general" /></dd></div>
        <div><dt>Ingresos distribuidos <Hint label="Ingreso atribuido" text={help.assigned} /></dt><dd><Amount value={totals.assigned} field="period-assigned" /></dd></div>
        <div><dt>Sin distribuir <Hint label="Sin distribuir" text={help.residual} /></dt><dd><Amount value={totals.residual} field="period-residual" /></dd></div>
        <div><dt>Porcentaje distribuido</dt><dd><Percentage value={totals.assignedPercent} /></dd></div>
      </dl>
      <dl className={styles.incomeOverviewBreakdown}>
        <div><dt><span className={styles.incomeOverviewDot} data-income-category="minimum" aria-hidden="true" />Mínimo atribuido <Hint label="Ingreso mínimo" text={help.minimum} /></dt><dd><Amount value={totals.minimumAssigned} field="period-minimum" /> MM$</dd></div>
        <div><dt><span className={styles.incomeOverviewDot} data-income-category="additional" aria-hidden="true" />Adicional por cobertura <Hint label="Ingreso adicional por cobertura" text={help.additional} /></dt><dd><Amount value={totals.additionalAssigned} field="period-additional" /> MM$</dd></div>
      </dl>
      <Proportion amounts={totals} global label="Distribución del período conciliado" />
      <p className={styles.incomeSummaryPercent}>
        <span><Percentage value={totals.assignedPercent} /> distribuido</span>
        <span><Percentage value={totals.residualPercent} /> sin distribuir</span>
      </p>
      {totals.state !== 'complete' && <p className={styles.incomeSummaryState} role="status">No es el total completo del período. Meses pendientes o incompatibles: {totals.missingMonths.map(m => months[m - 1]).join(', ')}.</p>}
    </div>

    <figure className={styles.incomeOverviewChart} aria-labelledby={chartHeading}>
      <figcaption id={chartHeading}>Distribución mensual <small>Cada barra representa el 100 % del ingreso general de su mes.</small></figcaption>
      <Legend />
      {summary.months.map(m => <div key={m.month} className={styles.incomeOverviewChartRow} data-income-chart-month={m.month}>
        <div className={styles.incomeOverviewChartLabel}><strong>{months[m.month - 1]}</strong><span><Amount value={m.general} field={'chart-general-' + m.month} /> MM$ disponibles</span></div>
        <div><Proportion amounts={m} label={months[m.month - 1]} />
          <p className={styles.incomeOverviewChartAmounts}>
            <span>Mínimo <Amount value={m.minimumAssigned} field={'chart-minimum-' + m.month} /></span>
            <span>Adicional <Amount value={m.additionalAssigned} field={'chart-additional-' + m.month} /></span>
            <span>Sin distribuir <Amount value={m.residual} field={'chart-residual-' + m.month} /></span>
            <small>MM$</small>
          </p>
          {m.assignedPercent === null && <p className={styles.incomeSummaryState}>{m.general === '0' ? 'Porcentaje no aplicable: ingreso general cero.' : 'Distribución pendiente de conciliación.'}</p>}
        </div>
      </div>)}
    </figure>

    <div className={styles.incomeOverviewTableScroll} tabIndex={0} role="region" aria-label="Conciliación mensual de ingresos">
      <table className={styles.incomeOverviewTable}>
        <caption>Conciliación mensual · MM$ a costo · {periodLabel}</caption>
        <thead><tr><th scope="col">Mes</th><th scope="col">Ingreso general</th><th scope="col"><span className={styles.incomeOverviewDot} data-income-category="minimum" aria-hidden="true" />Mínimo</th>
          <th scope="col"><span className={styles.incomeOverviewDot} data-income-category="additional" aria-hidden="true" />Adicional</th><th scope="col">Total distribuido</th><th scope="col"><span className={styles.incomeOverviewDot} data-income-category="residual" aria-hidden="true" />Sin distribuir</th><th scope="col">% distribuido</th></tr></thead>
        <tbody>{summary.months.map(m => <tr key={m.month} data-income-month={m.month} data-state={m.state}>
          <th scope="row">{months[m.month - 1]}<small>{m.state === 'pending' ? 'Pendiente / incompatible' : m.state === 'infeasible' ? 'Incluye NO VIABLES' : m.state === 'partial' ? 'Simulación parcial' : 'Provisional'}</small></th>
          <td><Amount value={m.general} field="general" /></td><td><Amount value={m.minimumAssigned} field="minimum" /></td><td><Amount value={m.additionalAssigned} field="additional" /></td>
          <td><Amount value={m.assigned} field="assigned" /></td><td><Amount value={m.residual} field="residual" /></td><td><Percentage value={m.assignedPercent} /></td>
        </tr>)}</tbody>
        <tfoot><tr data-income-period-total><th scope="row">{totalLabel}</th><td><Amount value={totals.general} field="total-general" /></td><td><Amount value={totals.minimumAssigned} field="total-minimum" /></td>
          <td><Amount value={totals.additionalAssigned} field="total-additional" /></td><td><Amount value={totals.assigned} field="total-assigned" /></td><td><Amount value={totals.residual} field="total-residual" /></td><td><Percentage value={totals.assignedPercent} /></td></tr></tfoot>
      </table>
    </div>

    <div className={styles.incomeSummaryFooter}>
      <p>Los importes sin distribuir permanecen en el escenario general. No son stock físico sobrante ni se atribuyen automáticamente a los grupos pendientes.</p>
      <details data-income-local><summary>Selección actual: {summary.localLabel} · Información local separada del total general</summary>
        {summary.months.map(m => <p key={m.month}>{months[m.month - 1]}: <Amount value={m.localAssigned} field={'local-' + m.month} /> MM$ atribuidos a esta selección
          {m.localPartial ? ' · Subtotal conocido parcial' : ''} · {m.localViable}/{m.localTotal} Tipos con trayectoria viable. Esta cifra ya está incluida en el total distribuido.</p>)}
      </details>
      <details data-income-provenance><summary>Procedencia y estado mensual · Aprobación financiera no validada</summary>
        {summary.months.map(m => <div key={m.month}><p><strong>{months[m.month - 1]} · {m.sourceLabel}</strong>. {m.origin}</p><p>{m.reason}
          {' '}{m.viableGroups}/{summary.totalGroups} grupos viables · {m.incompleteGroups} sin información suficiente · {m.nonviableGroups} no viables.
          {m.shortfall !== null && Number(m.shortfall) > 0 && ' Faltante conocido: ' + money.format(Number(m.shortfall)) + ' MM$.'}
          {summary.coverageDays > 0 && ' Objetivo de ' + summary.coverageDays + ' días: ' + m.targetAvailableGroups + ' grupos evaluables.'}
          {m.targetGap !== null && ' Necesidad adicional no satisfecha conocida: ' + money.format(Number(m.targetGap)) + ' MM$.'}
          {summary.coverageDays > 0 && m.targetAvailableGroups === 0 && ' Horizonte o trayectoria insuficiente; no se presume demanda cero posterior a diciembre.'}</p></div>)}
      </details>
      {summary.missingCostGroups.length > 0 && <details><summary>Grupos con proyección comercial incompleta ({summary.missingCostGroups.length})</summary>
        <p>{summary.missingCostGroups.join(' · ')}. Ausencia de información no equivale a cero ni a falta de necesidad.</p>
      </details>}
    </div>
  </section>;
}
