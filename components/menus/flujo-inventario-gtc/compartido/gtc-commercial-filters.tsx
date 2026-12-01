'use client';

import { GTC_ALL, gtcLabel, gtcOptions } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { GtcCatalog, GtcCombination, GtcField, GtcSelection } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { visiblePlanningSelection } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-navigation-visibility';
import styles from './flujo-inventario-gtc.module.css';

interface Props {
  collectionEnabled?: boolean;
  rows: readonly GtcCombination[];
  selection: GtcSelection;
  catalog: GtcCatalog | null;
  loading: boolean;
  error: string | null;
  onChange: (field: GtcField, value: string) => void;
  onRetry: () => void;
}
const fields: Array<{ field: GtcField; label: string; all: string }> = [
  { field: 'collection', label: 'Colección', all: 'Todas las colecciones' },
  { field: 'gender', label: 'Género', all: 'Todos los géneros' },
  { field: 'type', label: 'Tipo', all: 'Todos los tipos' },
];
export function GtcCommercialFilters({ rows, selection: originalSelection, catalog, loading, error, onChange, onRetry, collectionEnabled = true }: Props) {
  const selection=visiblePlanningSelection(originalSelection,collectionEnabled);
  const years = [...new Set(rows.flatMap(row => row.years))].sort((a, b) => a - b);
  return <>
    {fields.filter(({field})=>collectionEnabled || field !== 'collection').map(({ field, label, all }) => {
      const options = gtcOptions(rows, field, selection);
      const selected = selection[field];
      return <label key={field} className={styles.gtcCommercialField}>{label}
        <select aria-label={label} value={selected} disabled={loading || Boolean(error) || options.length === 0}
          title={selected === GTC_ALL ? all : gtcLabel(selected)} onChange={event => onChange(field, event.target.value)}>
          <option value={GTC_ALL}>{all}</option>
          {selected !== GTC_ALL && !options.includes(selected) && <option value={selected}>{gtcLabel(selected)}</option>}
          {options.map(value => <option key={value} value={value}>{gtcLabel(value)}</option>)}
        </select>
      </label>;
    })}
    <div className={styles.gtcCatalogStatus} aria-live="polite">
      <p>Clasificaciones obtenidas de movimientos históricos. No representan necesariamente disponibilidad presupuestaria del año planificado.</p>
      {loading ? <p role="status">Consultando clasificaciones comerciales de BigQuery…</p>
        : error ? <p className={styles.warning} role="alert">{error}{' '}
          <button type="button" className={styles.targetButton} onClick={onRetry}>Reintentar catálogo</button></p>
        : catalog && <p>{rows.length > 0 ? 'Cobertura del catálogo para Marca/Clase: ' + (years.join(', ') || 'año sin informar')
          + '. ' + rows.length + ' combinaciones de Marca/Clase en el catálogo.'
          : 'Sin combinaciones comerciales registradas para esta marca y clase. Puedes utilizar la planificación agregada.'}
          {' '}Catálogo consultado: {new Date(catalog.fetchedAt).toLocaleString('es-CL')}.</p>}
    </div>
  </>;
}
export function GtcDetailedSelection({ brand, className, selection, onReset }: {
  brand: string; className: string; selection: GtcSelection; onReset: () => void;
}) {
  const labels = { collection: 'Todas las colecciones', gender: 'Todos los géneros', type: 'Todos los tipos' };
  return <section className={styles.gtcDetailedPanel} aria-labelledby="gtc-detailed-selection-title">
    <h3 id="gtc-detailed-selection-title">Consulta detallada — Solo lectura</h3>
    <p>Selección comercial detallada. Los filtros están conectados a BigQuery, pero la planificación financiera de este alcance todavía no está disponible. La hoja agregada permanece conservada.</p>
    <dl className={styles.gtcSelectionSummary}>
      <div><dt>Marca</dt><dd>{brand}</dd></div>
      <div><dt>Clase</dt><dd>{className}</dd></div>
      {fields.map(({ field, label }) => <div key={field}><dt>{label}</dt>
        <dd>{selection[field] === GTC_ALL ? labels[field] : gtcLabel(selection[field])}</dd></div>)}
    </dl>
    <button type="button" className={styles.targetButton} onClick={onReset}>Volver a planificación agregada</button>
    <p className={styles.planFootnote}>Sin cifras financieras para este alcance. Edición y guardado detallado deshabilitados.</p>
  </section>;
}
