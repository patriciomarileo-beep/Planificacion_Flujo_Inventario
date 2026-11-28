'use client';

import { useState } from 'react';
import { GTC_ALL, gtcLabel, gtcOptions } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { GtcCombination, GtcField } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { DetailedScope } from './detailed-planning-model';
import { MONTHS } from './demo-data';
import { formatPlanningMargin, formatPlanningMoney } from './planning-number-format';
import { usePlanningDisplay } from './planning-display';
import type { DetailedHistoryReference } from './use-detailed-history-reference';
import styles from './flujo-inventario-gtc.module.css';

interface Props { scope: DetailedScope; catalogRows: readonly GtcCombination[]; reference: DetailedHistoryReference }
const fields: Array<{ field: GtcField; label: string; all: string }> = [
  { field: 'collection', label: 'Colección histórica de referencia', all: 'Todas las colecciones' },
  { field: 'gender', label: 'Género de referencia', all: 'Todos los géneros' },
  { field: 'type', label: 'Tipo de referencia', all: 'Todos los tipos' },
];
export function GtcHistoryReferences({ scope, catalogRows, reference }: Props) {
  const [expanded, setExpanded] = useState(true);
  const { moneyDecimals } = usePlanningDisplay();
  const { choice: resolved, years, history } = reference;
  const year = resolved.year;
  const money = (value: number | null) => value === null ? 'Pendiente' : formatPlanningMoney(value, moneyDecimals);
  const units = (value: number | null) => value === null ? 'Pendiente' : new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }).format(value);
  const margin = (value: number | null, status: string) => value === null ? status === 'not-calculable' ? 'No calculable' : 'Pendiente' : formatPlanningMargin(value);
  return <details className={styles.projectionReferences} open={expanded} onToggle={event => setExpanded(event.currentTarget.open)} data-gtc-history>
    <summary>Referencias históricas — Ventas y costos reales</summary>
    <p>Referencias transaccionales de solo lectura. Año planificado: {scope.year}. Consultar otra colección o año histórico no cambia el escenario ni precarga supuestos.</p>
    <div className={styles.gtcHistoryFilters}>
      {fields.map(({ field, label, all }) => <label key={field} className={styles.assumptionField}>{label}
        <select aria-label={label} value={resolved[field]} disabled={catalogRows.length === 0}
          onChange={event => reference.changeDimension(field, event.target.value)}>
          <option value={GTC_ALL}>{all}</option>
          {gtcOptions(catalogRows, field, resolved).map(value => <option key={value} value={value}>{gtcLabel(value)}</option>)}
        </select>
      </label>)}
      <label className={styles.assumptionField}>Año histórico de movimiento
        <select aria-label="Año histórico de movimiento" value={year ?? ''} disabled={years.length === 0}
          onChange={event => reference.changeYear(Number(event.target.value))}>
          {years.length === 0 && <option value="">Sin años con registros en el catálogo</option>}
          {years.map(value => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>
    </div>
    <p className={styles.planFootnote}>Referencia: {gtcLabel(resolved.collection)} / {gtcLabel(resolved.gender)} / {gtcLabel(resolved.type)} · Movimiento {year ?? 'sin año disponible'}. El año del nombre de colección no es el año calendario del movimiento.</p>
    {year === null ? <p role="status">Sin combinaciones históricas válidas en el catálogo para esta referencia.</p>
      : history.loading ? <p role="status">Consultando movimientos históricos de {year}…</p>
      : history.error ? <p className={styles.warning} role="alert">{history.error}{' '}
        <button type="button" className={styles.targetButton} onClick={history.retry}>Reintentar histórico</button></p>
      : history.data && <>
        <p className={styles.planFootnote}>Meses con registros: {history.data.monthsWithRecords.map(month => MONTHS[month - 1]).join(', ') || 'Ninguno'}.
          {' '}Sin registros: {history.data.monthsWithoutRecords.map(month => MONTHS[month - 1]).join(', ') || 'Ninguno'}.</p>
        {history.data.warnings.map(warning => <p className={styles.targetNotice} key={warning}>{warning}</p>)}
        <div className={styles.gtcHistoryScroll} role="region" aria-label="Tabla de referencias históricas comerciales" tabIndex={0}>
          <table className={styles.planningChartTable}>
            <caption>Movimiento {year} · {gtcLabel(resolved.collection)} · Importes en MM CLP; unidades sin conversión monetaria.</caption>
            <thead><tr><th scope="col">Mes</th><th scope="col">Venta neta MM$</th><th scope="col">Costo MM$</th><th scope="col">Unidades</th><th scope="col">Margen (%)</th><th scope="col">Registros</th></tr></thead>
            <tbody>{history.data.rows.map(row => <tr key={row.month} title={row.warnings.join(' ')}>
              <th scope="row">{MONTHS[row.month - 1]} {row.warnings.length > 0 && <span title={row.warnings.join(' ')}>⚠</span>}</th>
              <td>{row.present ? money(row.sales) : 'Sin registros'}</td><td>{row.present ? money(row.cost) : 'Sin registros'}</td>
              <td>{row.present ? units(row.units) : 'Sin registros'}</td><td>{row.present ? margin(row.margin, row.marginStatus) : 'Sin registros'}</td>
              <td>{row.records}</td>
            </tr>)}</tbody>
            {history.data.monthsWithRecords.length > 0 && <tfoot><tr>
              <th scope="row">Total registrado ({history.data.monthsWithRecords.length}/12 meses)</th>
              <td>{money(history.data.totals.sales)}</td><td>{money(history.data.totals.cost)}</td><td>{units(history.data.totals.units)}</td>
              <td>{margin(history.data.totals.margin, history.data.totals.sales === 0 ? 'not-calculable' : 'pending')}</td><td>{history.data.totals.records}</td>
            </tr></tfoot>}
          </table>
        </div>
        {history.data.rows.filter(row => row.warnings.length > 0).map(row => <p className={styles.planFootnote} key={row.month}>
          {MONTHS[row.month - 1]} {row.year}: {row.warnings.join(' ')}</p>)}
        <p className={styles.planFootnote}>El total suma únicamente los meses registrados; no certifica un año completo.
          {' '}Fuente: {history.data.table}. Versión de tabla: {new Date(history.data.sourceModifiedAt).toLocaleString('es-CL')}.
          {' '}Consulta: {new Date(history.data.snapshotTime).toLocaleString('es-CL')}.</p>
      </>}
  </details>;
}
