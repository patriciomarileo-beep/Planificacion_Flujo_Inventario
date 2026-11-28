'use client';

import { useId } from 'react';
import { Info } from 'lucide-react';
import type { IntermediateInventoryTargets } from './intermediate-inventory-target';
import type { FutureInventoryAssessment } from './future-inventory-target';
import styles from './flujo-inventario-gtc.module.css';

const months = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const money = new Intl.NumberFormat('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const exact = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 12 });
const days = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 });
const help = {
  coverage: 'Cuántos días alcanzaría el inventario si se vende según los costos proyectados de los próximos meses. No incluye ingresos posteriores al cierre. Es distinto de los Días Financieros acumulados.',
  target: 'Mercadería valorizada a costo necesaria para cubrir el horizonte de referencia. Se utilizan los meses siguientes al cierre y una convención de 30 días por mes.',
  otb: 'Diferencia entre inventario objetivo y stock proyectado; puede ser positiva o negativa. Un valor negativo indica inventario por encima de este objetivo.',
  additional: 'Inventario extra que haría falta para alcanzar la cobertura evaluada. Todavía no está asignado como ingreso; no representa una recepción ni una compra confirmada.',
};
function Hint({ label, text }: { label: string; text: string }) {
  const id = useId();
  return <span className={styles.incomeSummaryHint} tabIndex={0} aria-label={'Ayuda: ' + label} aria-describedby={id}>
    <Info size={12} aria-hidden="true" /><span role="tooltip" id={id}>{text}</span>
  </span>;
}
function Amount({ value, field, reason, signed = false }: { value: number | null; field: string; reason: string; signed?: boolean }) {
  return <td data-target-value={field} data-value={value ?? undefined} title={value === null ? reason : exact.format(value) + ' MM$ a costo. ' + reason}>
    {value === null ? <span aria-label={'Pendiente: ' + reason}>—</span> : (signed && value > 0 ? '+' : '') + money.format(value)}
  </td>;
}
function limitation(row: FutureInventoryAssessment): string {
  if (row.target.state === 'insufficient-horizon') return 'Pendiente: requiere proyección comercial posterior a diciembre de 2026.';
  if (row.target.state !== 'available') return row.target.reason;
  return row.coverage.state === 'at-least' ? 'Provisional · Cobertura mínima demostrada; horizonte limitado.'
    : row.coverage.state === 'exact' ? 'Provisional · Cobertura calculable.' : 'Objetivo provisional. ' + row.coverage.reason;
}
/** Only presents a separate evaluation; no edits, selectors or modification of planning rows. */
export function InventoryTargetSummary({ summary }: { summary: IntermediateInventoryTargets | null }) {
  const heading = useId();
  if (!summary) return null;
  return <section className={styles.incomeSummary} aria-labelledby={heading} data-future-targets data-target-state={summary.state}>
    <header className={styles.incomeSummaryHeader}>
      <div><h4 id={heading}>Inventario objetivo y cobertura futura</h4><p>{summary.label} · Mercadería en MM$ a costo · Solo lectura</p></div>
      <span className={styles.incomeSummaryScenario}>Referencia provisional · {summary.targetDays} días</span>
    </header>
    <p className={styles.incomeSummaryCoverage} data-target-cohort>
      {summary.partial ? 'SUBTOTAL PARCIAL ' : 'Selección: '}{summary.eligible}/{summary.total} Tipos evaluables · Mismo conjunto para stock y costos.
      {' '}El horizonte es una referencia técnica; no es una política aprobada.
    </p>
    {summary.rows.length ? <div className={styles.futureTargetScroll} tabIndex={0} role="region" aria-label={'Evaluación de inventario objetivo de ' + summary.label}>
      <table className={styles.futureTargetTable}>
        <caption>Posición al cierre, sin cambiar ingresos ni inventarios de la planificación.</caption>
        <thead><tr>
          <th scope="col">Mes de cierre</th><th scope="col">Stock final</th>
          <th scope="col">Cobertura futura <Hint label="Cobertura futura" text={help.coverage} /></th>
          <th scope="col">Horizonte</th><th scope="col">Inv. objetivo <Hint label="Inventario objetivo" text={help.target} /></th>
          <th scope="col">OTB <Hint label="OTB" text={help.otb} /></th>
          <th scope="col">Necesidad adicional <Hint label="Necesidad adicional" text={help.additional} /></th><th scope="col">Estado / limitación</th>
        </tr></thead>
        <tbody>{summary.rows.map(row => <tr key={row.close.month} data-target-close={row.close.month}>
          <th scope="row">{months[row.close.month - 1]} {row.close.year}</th>
          <Amount value={row.stock === null || row.coverage.state === 'invalid-stock' ? null : Number(row.stock)} field="stock" reason={summary.reason} />
          <td data-target-value="coverage" data-state={row.coverage.state} data-value={row.coverage.days ?? undefined} title={row.coverage.reason}>
            {row.coverage.days === null ? <span aria-label={'Pendiente: ' + row.coverage.reason}>—</span>
              : (row.coverage.state === 'at-least' ? '≥ ' : '') + days.format(row.coverage.days) + ' días'}
          </td>
          <td>{row.targetDays} días</td>
          <Amount value={row.target.inventory?.value ?? null} field="inventory" reason={row.target.reason} />
          <Amount value={row.target.otb?.value ?? null} field="otb" reason={row.target.reason} signed />
          <Amount value={row.target.additional?.value ?? null} field="additional" reason={row.target.reason} />
          <td className={styles.futureTargetState} data-target-value="state">{limitation(row)}</td>
        </tr>)}</tbody>
      </table>
    </div> : <p role="status" className={styles.incomeSummaryCoverage}>Pendiente: {summary.reason}</p>}
    <div className={styles.incomeSummaryFooter}>
      <p>La necesidad adicional es una evaluación al cierre, no un ingreso asignado. No se suman necesidades de meses consecutivos: pueden solaparse entre sí y con ingresos mínimos futuros ya previstos. Este panel evalúa el stock de la planificación vigente; no asigna nuevos ingresos.</p>
      {summary.excluded.length > 0 && <details><summary>Tipos no evaluables ({summary.excluded.length})</summary><p>{summary.excluded.join(' · ')}</p></details>}
      <details><summary>Procedencia de la evaluación</summary><p>{summary.reason}</p>{summary.provenance.map((p, i) => <p key={i}>{p}</p>)}</details>
    </div>
  </section>;
}
