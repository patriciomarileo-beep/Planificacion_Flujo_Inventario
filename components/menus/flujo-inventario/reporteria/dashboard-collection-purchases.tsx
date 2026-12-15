'use client';

import { useId, useState } from 'react';
import { ShoppingBag } from 'lucide-react';
import { MONTHS } from '../compartido/demo-data';
import { PlanningDecimalsControl, usePlanningDisplay } from '../compartido/planning-display';
import { formatPlanningMoney } from '../compartido/planning-number-format';
import { LoadingStatus } from '../compartido/loading-status';
import { buildCollectionPurchaseSummary, collectionPurchaseMonths, defaultPurchaseCollection, isCollectionForYear } from './dashboard-collection-summary-model';
import type { CollectionPurchasesState } from '../compartido/use-collection-purchases';
import styles from '../compartido/flujo-inventario.module.css';

export function DashboardCollectionPurchases({ year, state }: { year: number; state?: CollectionPurchasesState }) {
  const headingId = useId(), noteId = useId();
  const { moneyDecimals } = usePlanningDisplay();
  const [choices, setChoices] = useState<Record<string, { collection: string; fullYear: boolean }>>({});
  const response = state?.response?.year === year ? state.response : null;
  const scope = `${response?.brand}|${response?.className}|${year}`;
  const collections = (response?.collections ?? []).filter(item => isCollectionForYear(item.collection, year));
  const choice = choices[scope];
  const name = collections.some(item => item.collection === choice?.collection) ? choice!.collection : defaultPurchaseCollection(collections, year);
  const collection = collections.find(item => item.collection === name);
  const fullYear = choice?.fullYear ?? false;
  const months = collectionPurchaseMonths(name, fullYear);
  const summary = collection ? buildCollectionPurchaseSummary(collection, months) : null;
  const money = (value: number | null) => value === null ? '—' : formatPlanningMoney(value, moneyDecimals);
  const update = (next: { collection: string; fullYear: boolean }) => setChoices(current => ({ ...current, [scope]: next }));
  const renderRow = (row: NonNullable<typeof summary>['total'], total = false) => <tr key={row.label} data-purchase-class={row.label}>
    <th scope="row">{total ? row.label : row.label.charAt(0) + row.label.slice(1).toLocaleLowerCase('es')}</th>
    {[row.advance, ...row.values, row.total, row.approved, row.toOrder].map((value, index) => <td key={index}
      data-purchase-column={index} data-purchase-value={value ?? undefined}
      className={index === months.length + 3 ? styles.collectionToOrder : index === months.length + 1 ? styles.collectionTotal : index === 0 || index === months.length + 2 ? styles.financialMissing : undefined}
      title={index === 0 || index === months.length + 2 ? 'Valor fijo 0, según la definición del cuadro.' : value === null ? 'Importe pendiente; no se muestra un total parcial.' : `${new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 }).format(value)} MM CLP.`}>
      {money(value)}
    </td>)}
  </tr>;
  return <section className={styles.dashboardFinancialPanel} aria-labelledby={headingId}>
    <div className={styles.sectionHeading}>
      <div><span className={styles.dashboardEyebrow}>Plan de compra · {year}</span><h3 id={headingId}>Compras por colección</h3><p>Distribución por clase y mes · MM CLP</p></div>
      <PlanningDecimalsControl />
    </div>
    {state?.loading ? <LoadingStatus compact title="Preparando compras" detail="Consultando las colecciones del año seleccionado." />
      : state?.error ? <p role="alert" className={styles.collectionEmpty}>{state.error}{' '}<button type="button" className={styles.targetButton} onClick={state.retry}>Reintentar compras</button></p>
      : !collection || !summary ? <p className={styles.collectionEmpty}>Sin compras por colección para los filtros seleccionados.</p> : <>
        <div className={styles.collectionToolbar}>
          <span className={styles.commercialCardIcon}><ShoppingBag size={19} aria-hidden="true" /></span>
          <label>Colección<select data-reporting-collection value={name} onChange={event => update({ collection: event.target.value, fullYear: false })}>
            {collections.map(item => <option key={item.collection} value={item.collection}>{item.collection}</option>)}
          </select></label>
          <label>Período<select data-reporting-purchase-period value={fullYear ? 'year' : 'season'} onChange={event => update({ collection: name, fullYear: event.target.value === 'year' })}>
            <option value="season">{collectionPurchaseMonths(name).length === 12 ? 'Enero–diciembre' : name.startsWith('VERANO') ? 'Julio–diciembre' : 'Enero–junio'}</option>
            {collectionPurchaseMonths(name).length < 12 && <option value="year">Enero–diciembre</option>}
          </select></label>
          <span className={styles.collectionScope}>{response?.brand} · {response?.className === '__TOTAL_BRAND__' ? 'TODAS' : response?.className}</span>
        </div>
        <div className={styles.costSummaryHighlights}>
          {[{ label: 'Compra total del período', value: summary.total.total }, { label: 'Aprobado', value: summary.total.approved }, { label: 'A pedir', value: summary.total.toOrder }].map(item => <div key={item.label}><span>{item.label}</span><strong>{money(item.value)}<small>MM CLP</small></strong></div>)}
        </div>
        <div className={styles.costSummaryScroll} role="region" aria-label={`Compra ${name}`} tabIndex={0}>
          <table className={styles.collectionPurchaseTable} aria-describedby={noteId} data-collection-purchases={name}>
            <caption className={styles.srOnly}>Compra {name}, año calendario {year}</caption>
            <thead><tr><th scope="col">Clase</th><th scope="col">Adelanto</th>{months.map(month => <th key={month} scope="col">{MONTHS[month - 1]}-{String(year).slice(-2)}</th>)}<th scope="col">TTL</th><th scope="col">Aprobado</th><th scope="col" className={styles.collectionToOrder}>A pedir</th></tr></thead>
            <tbody>{summary.rows.map(row => renderRow(row))}</tbody>
            <tfoot>{renderRow(summary.total, true)}</tfoot>
          </table>
        </div>
      </>}
    <details className={styles.dashboardMethodology}><summary>Origen y cálculo de la compra</summary><p id={noteId} className={styles.planFootnote}>Los Ingresos de Hoja mensual, automáticos y modificados actuales o guardados, se asignan por clase y mes para todos los años planificados: enero–junio a INVIERNO y julio–diciembre a VERANO del año calendario seleccionado, aunque la colección de origen tenga otro año. Cada ingreso reemplaza la compra del mes, sin duplicarse en otras colecciones. TODAS consolida los mismos calendarios por clase que Hoja mensual, incluyendo sus ingresos y saldos guardados. TTL = Adelanto + suma de los meses visibles. A pedir = TTL − Aprobado. Adelanto y Aprobado se mantienen en 0 según la definición del cuadro.
      {' '}INVIERNO muestra enero–junio y VERANO julio–diciembre; Año completo permite consultar todas las llegadas de esa colección en el año. Una compra nula o no numérica deja pendiente su total.</p></details>
  </section>;
}
