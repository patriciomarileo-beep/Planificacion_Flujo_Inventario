'use client';

import { useId } from 'react';
import type { AnnualPlanFilters } from '@/lib/menus/flujo-inventario/compartido/inventory-annual-plan';
import { TOTAL_BRAND_VALUE } from '@/lib/menus/flujo-inventario/compartido/inventory-brand-plan';
import type { MonthlyPlanVersionSelection } from './use-monthly-plan-version-selection';
import styles from '../compartido/flujo-inventario.module.css';

const date = (raw: string) => new Date(raw).toLocaleString('es-CL', { timeZone: 'America/Santiago', hourCycle: 'h23' });
export function MonthlyPlanVersionBrowser({ filters, selection, onRestore }: { filters: AnnualPlanFilters; selection: MonthlyPlanVersionSelection; onRestore?: () => void }) {
  const id = useId();
  const metadata = selection.version ?? selection.versions.find(version => version.id === selection.selectedId);
  return <section className={styles.planVersionBrowser} aria-label="Versiones de Hoja mensual">
    <div><h4>Versiones guardadas</h4><p>{filters.brand} · {filters.className === TOTAL_BRAND_VALUE ? 'TODAS' : filters.className} · {filters.year}</p></div>
    <div className={styles.planVersionSelection}>
      <label htmlFor={id}>Versión de la hoja</label>
      <select id={id} value={selection.selectedId} onChange={event => selection.select(event.target.value)}>
        <option value="">Forecast principal</option>
        {selection.selectedId && !selection.versions.some(version => version.id === selection.selectedId)
          && <option value={selection.selectedId}>Versión seleccionada</option>}
        {selection.versions.map(version => <option key={version.id} value={version.id}>
          {date(version.createdAt)} · {version.createdBy} · {version.description}
        </option>)}
      </select>
      <button className={styles.targetButton} type="button" disabled={selection.loadingHistory} onClick={selection.refresh}>Actualizar versiones</button>
      {selection.selectedId && <button className={styles.targetButton} type="button" onClick={() => selection.select('')}>Volver a hoja actual</button>}
    </div>
    {selection.loadingHistory && <p role="status">Consultando versiones para los filtros seleccionados…</p>}
    {!selection.loadingHistory && !selection.historyError && selection.versions.length === 0 && <p>No hay versiones guardadas para esta marca, clase y año.</p>}
    {selection.historyError && <p role="alert">{selection.historyError}</p>}
    {selection.selectedId && metadata && <div className={styles.planVersionMetadata}>
      <strong>Versión guardada · Solo lectura</strong>
      <p><time dateTime={metadata.createdAt}>{date(metadata.createdAt)}</time> · {metadata.createdBy}</p>
      <p>{metadata.description}</p>
      {onRestore && selection.version && <button type="button" className={styles.planSaveButton} onClick={onRestore}>Recuperar para editar</button>}
    </div>}
    {selection.versionError && <p role="alert">{selection.versionError} <button className={styles.targetButton} type="button" onClick={selection.retryVersion}>Reintentar versión</button></p>}
  </section>;
}
