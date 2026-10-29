'use client';

import { useEffect, useRef, useState } from 'react';
import { TOOLBOX_LABEL } from '@/lib/inventory-budget';
import type { InventoryBudget, SalesSource } from '@/lib/inventory-budget';
import styles from './inventory-flow.module.css';

interface Props {
  source: SalesSource;
  budget: InventoryBudget | null;
  loading: boolean;
  error: string | null;
  hasEdits: boolean;
  onChange: (source: SalesSource, keepManual: boolean) => void;
  onRetry: () => void;
}

export function SalesBasePanel({ source, budget, loading, error, hasEdits, onChange, onRetry }: Props) {
  const [pending, setPending] = useState<SalesSource | null>(null);
  const [notice, setNotice] = useState('');
  const dialog = useRef<HTMLDivElement>(null);
  const select = useRef<HTMLSelectElement>(null);
  const available = budget !== null && budget.availability !== 'missing';
  const name = (value: SalesSource) => value === 'toolbox' ? TOOLBOX_LABEL : 'Simulación basada en histórico';
  useEffect(() => { if (pending) dialog.current?.focus(); }, [pending]);
  const change = (next: SalesSource, keepManual: boolean) => {
    onChange(next, keepManual); setPending(null);
    setNotice(keepManual ? 'Base cambiada. Se conservaron todas las ediciones manuales.'
      : 'Base cambiada. Solo se restauraron las ventas sugeridas de 2027; los demás supuestos se conservaron.');
    select.current?.focus();
  };

  return <section className={styles.salesBasePanel} aria-labelledby="sales-base-title">
    <div className={styles.salesBaseHeading}>
      <label><strong id="sales-base-title">Base de ventas 2027</strong>
        <select ref={select} value={source} aria-label="Base de ventas 2027" onChange={(event) => {
          const next = event.target.value as SalesSource;
          if (next === source || (next === 'toolbox' && !available)) return;
          if (hasEdits) { setNotice(''); setPending(next); } else change(next, true);
        }}>
          <option value="toolbox" disabled={!available}>{TOOLBOX_LABEL}</option>
          <option value="history">Simulación basada en histórico</option>
        </select>
      </label>
      <p><strong>Fuente activa: {name(source)}.</strong><br />Ventas y márgenes sugeridos de 2027 siguen la base elegida. Se conservan márgenes editados, ingresos, ajustes y stock inicial.</p>
    </div>
    {loading && <p role="status">Consultando estimado Toolbox… La fuente activa no cambia automáticamente.</p>}
    {error && <div className={styles.warning} role="alert">{error} {source === 'toolbox' && 'Las ventas 2027 sin edición manual quedan pendientes; no se sustituyen por históricos.'}
      <button type="button" className={styles.targetButton} onClick={onRetry}>Reintentar lectura Toolbox</button>
    </div>}
    {budget && <>
      <p className={styles.planFootnote}>Ejecución: {budget.executionDate ?? 'No disponible'} · Todos los negocios{budget.businesses.length > 0 && `: ${budget.businesses.join(', ')}`}.
        {' '}Estimado provisional; no equivale a OP. Caché del servidor: cinco minutos. La base cargada se conserva durante esta sesión; recargue para volver a consultarla.</p>
      {budget.allZero && <p className={styles.targetNotice} role="status">El estimado 2027_E contiene ventas cero en los doce meses para esta selección. Verificar si existe planificación comercial cargada.
        {' '}Puede elegir explícitamente esa base de cero o conservar la simulación histórica.</p>}
      {budget.availability === 'missing' && <p className={styles.targetNotice}>No hay registros utilizables del estimado para esta selección. La simulación histórica continúa disponible.</p>}
      {budget.availability === 'partial' && <p className={styles.targetNotice}>Estimado parcial: los meses ausentes, nulos o inválidos quedarán pendientes si elige Toolbox. Puede completarlos mediante ventas manuales.</p>}
      <details className={styles.budgetWarnings}><summary>Procedencia y advertencias de Toolbox</summary><ul>{budget.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul></details>
    </>}
    <p className={styles.planFootnote}>2028–2029 conservan ventas basadas en históricos y crecimiento compuesto. Sus saldos arrastran el inventario calculado de 2027; no son presupuestos Toolbox.</p>
    {notice && <p role="status" className={styles.planFootnote}>{notice}</p>}
    {pending && <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="false" aria-labelledby="base-change-title"
      className={styles.baseChangeDialog} onKeyDown={(event) => { if (event.key === 'Escape') { setPending(null); select.current?.focus(); } }}>
      <strong id="base-change-title">Cambiar a {name(pending)}</strong>
      <p>Existen ajustes en el escenario. Elija qué hacer con las ventas manuales de 2027. Los márgenes editados se conservan; los no editados siguen la base elegida. Ingresos, ajustes y ediciones de otros años se mantienen.</p>
      <div><button className={styles.targetButton} type="button" onClick={() => change(pending, true)}>Cambiar base y conservar ventas editadas</button>
        <button className={styles.targetButton} type="button" onClick={() => change(pending, false)}>Cambiar base y restaurar ventas sugeridas</button>
        <button className={styles.targetButton} type="button" onClick={() => { setPending(null); select.current?.focus(); }}>Cancelar cambio de base</button></div>
    </div>}
  </section>;
}
