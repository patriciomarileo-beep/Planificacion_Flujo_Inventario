'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { GTC_ALL, gtcLabel } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { GtcCombination, GtcField } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { hierarchyOptions, rememberedKey } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-navigation';
import type { GtcLevel, GtcNavigationSession } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-navigation';
import { visiblePlanningNavigation } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-navigation-visibility';
import styles from './flujo-inventario-gtc.module.css';

interface Props {
  collectionEnabled?: boolean;
  brand: string;
  className: string;
  year: number;
  session: GtcNavigationSession;
  rows: readonly GtcCombination[];
  loading: boolean;
  error: string | null;
  onChoose: (field: GtcField, value: string) => void;
  onVisit: (level: GtcLevel) => void;
}
const labels: Record<GtcField, string> = { gender: 'Género', type: 'Tipo', collection: 'Colección' };
export function PlanningNavigation({ brand, className, year, session: originalSession, rows, loading, error, onChoose, onVisit, collectionEnabled = true }: Props) {
  const session=visiblePlanningNavigation(originalSession,collectionEnabled);
  const [storedField, setField] = useState<GtcField | null>(null);
  const field=collectionEnabled || storedField !== 'collection' ? storedField : null;
  const [draft, setDraft] = useState('');
  const root = useRef<HTMLElement>(null);
  const select = useRef<HTMLSelectElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const id = useId();
  const scope = JSON.stringify([brand, className, year, session.selection, session.level]);
  const options = field ? hierarchyOptions(rows, field, session.selection) : [];
  useEffect(() => { setField(null); }, [scope,collectionEnabled]);
  useEffect(() => {
    if (!field) return;
    select.current?.focus();
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setField(null);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [field]);
  const close = () => { setField(null); trigger.current?.focus(); };
  const open = (next: GtcField, button: HTMLButtonElement) => {
    if(next === 'collection' && !collectionEnabled) return;
    trigger.current = button;
    if (field === next) { close(); return; }
    const available = hierarchyOptions(rows, next, session.selection);
    const previous = session.selection[next] !== GTC_ALL ? session.selection[next]
      : session.remembered[rememberedKey(next, session.selection)];
    setDraft(previous && available.includes(previous) ? previous : available[0] ?? '');
    setField(next);
  };
  const pending = session.selection.gender === GTC_ALL ? 'gender' : session.selection.type === GTC_ALL ? 'type'
    : collectionEnabled && session.selection.collection === GTC_ALL ? 'collection' : null;
  const steps: GtcLevel[] = ['general','gender','type','collection'];
  const confirmed = (['gender','type','collection'] as const).filter(key => (key !== 'collection' || collectionEnabled) && session.selection[key] !== GTC_ALL);
  return <nav ref={root} className={styles.planningNavigation} aria-label="Niveles de planificación"
    data-navigation-level={session.level} onBlur={event => {
      if (field && !event.currentTarget.contains(event.relatedTarget as Node | null)) setField(null);
    }} onKeyDown={event => {
      if (event.key === 'Escape' && field) { event.preventDefault(); close(); }
    }}>
    <ol>
      <li><button type="button" aria-current={session.level === 'general' ? 'page' : undefined}
        onClick={() => onVisit('general')}>{brand} / {className}</button></li>
      {confirmed.map(key => <li key={key} data-navigation-step={key}
        data-navigation-position={session.level===key?'active':steps.indexOf(key)>steps.indexOf(session.level)?'future':'previous'}>
        <ChevronRight size={14} aria-hidden="true" />
        <button type="button" aria-current={session.level === key ? 'page' : undefined}
          onClick={() => onVisit(key)}>{gtcLabel(session.selection[key])}</button>
        <button type="button" aria-label={'Cambiar ' + labels[key]} aria-expanded={field === key}
          aria-controls={field === key ? id : undefined} disabled={loading || Boolean(error)}
          onClick={event => open(key, event.currentTarget)}><ChevronDown size={14} aria-hidden="true" /></button>
      </li>)}
      {pending && <li><ChevronRight size={14} aria-hidden="true" />
        <button type="button" aria-expanded={field === pending} aria-controls={field === pending ? id : undefined}
          disabled={loading || Boolean(error) || hierarchyOptions(rows,pending,session.selection).length === 0}
          onClick={event => open(pending,event.currentTarget)}>{labels[pending]} <ChevronDown size={14} aria-hidden="true" /></button>
      </li>}
    </ol>
    {field && <div id={id} role="dialog" aria-label={'Seleccionar ' + labels[field]} className={styles.navigationPicker}>
      <label>{labels[field]}<select ref={select} aria-label={'Seleccionar ' + labels[field]} value={draft}
        onChange={event => setDraft(event.target.value)}>
        {options.map(value => <option key={value} value={value}>{gtcLabel(value)}</option>)}
      </select></label>
      <div><button type="button" className={styles.targetButton} disabled={!options.includes(draft)}
        onClick={() => { onChoose(field,draft); close(); }}>Aceptar</button>
        <button type="button" className={styles.targetButton} onClick={close}>Cancelar</button></div>
    </div>}
    {loading && <small role="status">Cargando opciones…</small>}
    {error && <small role="status">Catálogo no disponible. Puedes conservar el contexto actual y reintentar desde Opciones avanzadas.</small>}
    {!loading && !error && pending && hierarchyOptions(rows,pending,session.selection).length === 0
      && <small role="status">Sin opciones registradas para el siguiente nivel.</small>}
    {session.legacy && <small>Filtros compatibles activos. Puedes volver al nivel general para explorar Género → Tipo{collectionEnabled ? ' → Colección' : ''}.</small>}
  </nav>;
}
