'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { CopyPlus, LoaderCircle } from 'lucide-react';
import type { AnnualPlanFilters } from '@/lib/menus/flujo-inventario/compartido/inventory-annual-plan';
import { confirmedAnnualVersion, confirmedVersionSummary, validateVersionMonths, VERSION_DESCRIPTION_MAX_LENGTH } from '@/lib/menus/flujo-inventario/compartido/inventory-annual-plan-version';
import type { AnnualPlanVersion, AnnualPlanVersionMonth, AnnualPlanVersionSummary } from '@/lib/menus/flujo-inventario/compartido/inventory-annual-plan-version';
import { TOTAL_BRAND_VALUE } from '@/lib/menus/flujo-inventario/compartido/inventory-brand-plan';
import { planningDataCache } from '../compartido/planning-data-cache';
import styles from '../compartido/flujo-inventario.module.css';

const date = (value: string) => new Date(value).toLocaleString('es-CL', { timeZone: 'America/Santiago', hourCycle: 'h23' });
const message = (error: unknown) => error instanceof Error && !(error instanceof TypeError) && !(error instanceof SyntaxError)
  ? error.message : 'No se pudo confirmar la operación. Consulta las versiones guardadas antes de reintentar.';

function VersionDialog({ filters, months, onClose, onSaved }: {
  filters: AnnualPlanFilters; months: AnnualPlanVersionMonth[]; onClose: () => void; onSaved?: (version: AnnualPlanVersion) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(false);
  const mounted = useRef(true);
  const titleId = useId(), descriptionId = useId();
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<AnnualPlanVersionSummary | null>(null);
  const [versions, setVersions] = useState<AnnualPlanVersionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    mounted.current = true;
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ marca: filters.brand, clase: filters.className, anio: String(filters.year) });
    setLoading(true); setHistoryError(null);
    fetch(`/api/inventory-annual-plan-versions?${params}`, { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (response.status === 401 || response.status === 403) planningDataCache.denyAccess();
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || 'No se pudieron consultar las versiones.');
        if (body.source !== 'bigquery' || !Array.isArray(body.versions)) throw new Error('Respuesta de versiones inválida.');
        const confirmed = body.versions.slice(0, 50).map((version: unknown) => confirmedVersionSummary(version, filters));
        if (!controller.signal.aborted) setVersions(confirmed);
      }).catch(reason => { if (!controller.signal.aborted) setHistoryError(message(reason)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [filters, retry]);

  async function save() {
    if (pending.current || saved) return;
    pending.current = true; setSaving(true); setError(null);
    try {
      const response = await fetch('/api/inventory-annual-plan-versions', { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...filters, months, description }) });
      if (response.status === 401 || response.status === 403) planningDataCache.denyAccess();
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'No se pudo guardar la versión.');
      if (body.source !== 'bigquery') throw new Error('No se pudo confirmar el guardado en BigQuery.');
      const version = confirmedAnnualVersion(body.version, filters);
      if (mounted.current) {
        setSaved(version);
        setVersions(current => [version, ...current.filter(point => point.id !== version.id)].slice(0, 50));
        onSaved?.(version);
      }
    } catch (reason) { if (mounted.current) setError(message(reason)); }
    finally { pending.current = false; if (mounted.current) setSaving(false); }
  }
  return <dialog ref={dialog} className={`${styles.planSaveDialog} ${styles.planVersionDialog}`} aria-labelledby={titleId}
    onCancel={event => { if (pending.current) event.preventDefault(); }} onClose={onClose}>
    <h4 id={titleId}>Guardar versión de Hoja mensual</h4>
    <p className={styles.planSaveDialogScope}>{filters.brand} · {filters.className === TOTAL_BRAND_VALUE ? 'TODAS' : filters.className} · {filters.year}</p>
    {saved ? <div className={styles.planSaveConfirmation} role="status">
      <div><strong>Versión guardada correctamente</strong><p>{date(saved.createdAt)} · {saved.createdBy}</p><p>{saved.description}</p></div>
    </div> : <form className={styles.planVersionForm} onSubmit={event => { event.preventDefault(); void save(); }}>
      <p>Se conservarán los 12 meses que muestra la hoja para {filters.year}. El autor se registra con tu cuenta de usuario.</p>
      <label htmlFor={descriptionId}>Descripción de la versión</label>
      <textarea autoFocus id={descriptionId} value={description} required maxLength={VERSION_DESCRIPTION_MAX_LENGTH} rows={4}
        disabled={saving} placeholder="Ejemplo: Revisión del presupuesto de compras de diciembre"
        onChange={event => setDescription(event.target.value)} />
      <small>{description.length}/{VERSION_DESCRIPTION_MAX_LENGTH} caracteres</small>
      {error && <p role="alert" className={styles.scenarioMissing}>{error}</p>}
      <div className={styles.planHeadingActions}>
        <button type="button" className={styles.targetButton} disabled={saving} onClick={onClose}>Cancelar</button>
        <button type="submit" className={styles.planSaveButton} disabled={saving || loading || !description.trim()} aria-busy={saving}>
          {saving && <LoaderCircle className={styles.planSaveSpinner} size={16} aria-hidden="true" />}
          {saving ? 'Guardando versión…' : 'GUARDAR VERSIÓN'}
        </button>
      </div>
    </form>}
    <section aria-label={`Versiones guardadas de ${filters.year}`} className={styles.planVersionHistory}>
      <h5>Últimas versiones de {filters.year}</h5>
      {loading && <p role="status">Consultando versiones…</p>}
      {historyError && <p role="alert">{historyError} <button className={styles.targetButton} type="button" disabled={saving} onClick={() => setRetry(value => value + 1)}>Reintentar consulta</button></p>}
      {!loading && !historyError && versions.length === 0 && <p>No hay versiones guardadas para este año, marca y clase.</p>}
      <ol>{versions.map(version => <li key={version.id}>
        <strong><time dateTime={version.createdAt}>{date(version.createdAt)}</time></strong>
        <span>{version.createdBy}</span><p>{version.description}</p>
      </li>)}</ol>
    </section>
    {saved && <button autoFocus type="button" className={styles.planSaveButton} onClick={onClose}>Cerrar</button>}
  </dialog>;
}

export function MonthlyPlanVersions({ filters, readSnapshot, disabled, onSaved }: {
  filters: AnnualPlanFilters; readSnapshot: () => AnnualPlanVersionMonth[] | null; disabled?: boolean; onSaved?: (version: AnnualPlanVersion) => void;
}) {
  const [snapshot, setSnapshot] = useState<{ filters: AnnualPlanFilters; months: AnnualPlanVersionMonth[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = () => {
    setError(null);
    try {
      const months = readSnapshot();
      if (months) setSnapshot({ filters: { ...filters }, months: validateVersionMonths(months, filters.year) });
    } catch (reason) { setError(message(reason)); }
  };
  return <>
    <button type="button" className={styles.targetButton} disabled={disabled} onClick={open}>
      <CopyPlus size={16} aria-hidden="true" />GUARDAR VERSIÓN
    </button>
    {error && <span role="alert">{error}</span>}
    {snapshot && <VersionDialog filters={snapshot.filters} months={snapshot.months} onClose={() => setSnapshot(null)} onSaved={onSaved} />}
  </>;
}
