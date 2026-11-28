'use client';

import { useState } from 'react';
import { MONTHS } from './demo-data';
import { collectionCompletionPreview } from './collection-planning-state';
import type { CollectionCompletionSelection, CollectionPlanningAction, CollectionPlanningDraft } from './collection-planning-state';
import type { PreparedCollectionSource } from './planning-source-adapter';
import styles from './flujo-inventario-gtc.module.css';

interface Props {
  prepared: PreparedCollectionSource;
  draft: CollectionPlanningDraft;
  dispatch: (action: CollectionPlanningAction) => void;
}
const ALL_PENDING = '__ALL_PENDING_BUSINESSES__';
export function CollectionPendingCompletion({ prepared, draft, dispatch }: Props) {
  const [months, setMonths] = useState<number[]>([]);
  const [variable, setVariable] = useState<'sales' | 'receipts'>('sales');
  const [businessChoices, setBusinessChoices] = useState<string[]>([]);
  const [decision, setDecision] = useState<'zero' | 'amount' | 'activity'>('activity');
  const [reviewedToken, setReviewedToken] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [raw, setRaw] = useState('');
  const names = [...new Set(prepared.months.flatMap(month => month.businesses.map(row => row.name)))];
  const makeSelection = (m = months, v = variable, b = businessChoices, d = decision, r = raw): CollectionCompletionSelection => ({
    months: m, variable: v, decision: d, ...(d === 'amount' ? { raw: r } : {}),
    businesses: b.includes(ALL_PENDING) ? names : b.map(raw => JSON.parse(raw) as string | null),
  });
  const selection = makeSelection();
  const preview = collectionCompletionPreview(prepared, draft, selection);
  const current = reviewedToken === preview.token;
  const review = (next: CollectionCompletionSelection) => {
    setReviewedToken(collectionCompletionPreview(prepared, draft, next).token); setNotice('');
  };
  const warnings = [...new Set(preview.cells.flatMap(cell => cell.warnings))];
  const label = (month: number, name: string | null) => MONTHS[month - 1] + ' ' + prepared.scope.year
    + (variable === 'sales' ? ' · ' + (name ?? 'Sin negocio informado') : ' · Ingresos previstos');
  const incompleteSales = prepared.months.filter(month => !month.salesComplete).map(month => MONTHS[month.month - 1]).join(', ') || 'ninguno';
  const incompleteReceipts = prepared.months.filter(month => month.receipts.value === null).map(month => MONTHS[month.month - 1]).join(', ') || 'ninguno';

  return <details className={styles.projectionReferences} aria-label="Completar meses pendientes">
    <summary>Completar meses pendientes</summary>
    <p>Ventas incompletas: {incompleteSales}. Ingresos pendientes: {incompleteReceipts}.
      Solo se completan las celdas seleccionadas sin una decisión previa; ventas e ingresos se tratan por separado.</p>
    <div className={styles.completionChoices}>
      <label>Variable financiera <select aria-label="Variable a completar" value={variable}
        onChange={event => { const next = event.target.value as 'sales' | 'receipts'; setVariable(next); review(makeSelection(months, next)); }}>
        <option value="sales">Ventas por negocio</option><option value="receipts">Ingresos previstos</option>
      </select></label>
      <label>Decisión <select aria-label="Decisión para meses pendientes" value={decision}
        onChange={event => { const next = event.target.value as 'zero' | 'amount' | 'activity'; setDecision(next); review(makeSelection(months, variable, businessChoices, next)); }}>
        <option value="activity">Se espera actividad: completar en la hoja</option>
        <option value="zero">{variable === 'sales' ? 'Sin ventas previstas' : 'Sin ingresos adicionales previstos'}</option>
        <option value="amount">Importe manual previsto para cada celda seleccionada</option>
      </select></label>
      {decision === 'amount' && <label>Importe por celda · MM CLP
        <input type="number" min="0" step="any" inputMode="decimal" aria-label="Importe manual para pendientes"
          value={raw} placeholder="Definir supuesto" onChange={event => {
            setRaw(event.target.value); review(makeSelection(months, variable, businessChoices, decision, event.target.value));
          }} />
      </label>}
      {variable === 'sales' && <label>Negocios (selección múltiple)
        <select multiple size={4} aria-label="Negocios a completar" value={businessChoices}
          onChange={event => {
            const next = Array.from(event.target.selectedOptions, option => option.value);
            setBusinessChoices(next); review(makeSelection(months, variable, next));
          }}>
          <option value={ALL_PENDING}>Todos los negocios pendientes</option>
          {names.map(name => <option key={JSON.stringify(name)} value={JSON.stringify(name)}>{name ?? 'Sin negocio informado'}</option>)}
        </select>
      </label>}
    </div>
    <button type="button" className={styles.targetButton} onClick={() => {
      const next = prepared.months.filter(month => variable === 'receipts'
        ? month.receipts.value === null : !month.salesComplete).map(month => month.month);
      const choices = variable === 'sales' && !businessChoices.length ? [ALL_PENDING] : businessChoices;
      setMonths(next); setBusinessChoices(choices); review(makeSelection(next, variable, choices));
    }}>Seleccionar meses pendientes</button>
    <fieldset className={styles.completionMonths}>
      <legend>Meses — selección explícita</legend>
      {MONTHS.map((name, index) => <label key={index}>
        <input type="checkbox" aria-label={'Completar ' + name + ' ' + prepared.scope.year}
          checked={months.includes(index + 1)} onChange={event => {
            const next = event.target.checked ? [...months, index + 1].sort((a, b) => a - b) : months.filter(month => month !== index + 1);
            setMonths(next); review(makeSelection(next));
          }} />{name}
      </label>)}
    </fieldset>
    <div aria-label="Vista previa de celdas pendientes" aria-live="polite">
      <p>{preview.cells.length} celdas {decision === 'zero' ? 'recibirán cero como supuesto manual'
        : decision === 'amount' ? 'recibirán ' + (raw || 'un importe pendiente') + ' MM CLP cada una como supuesto explícito'
        : 'seguirán pendientes para edición en la hoja'}.
        {' '}{preview.protectedCells.length} celdas conservan valores o decisiones existentes.</p>
      {preview.cells.some(cell => cell.explicitCost) && <p>
        Para los negocios sin margen definido, esta decisión incluye salidas a costo cero mediante la edición original.
        El margen queda no calculable; no se inventa un porcentaje.
      </p>}
      {warnings.length > 0 && <p>La selección incluye advertencias o propuestas sin adoptar. Confirmar será una decisión manual futura;
        no valida ni corrige el histórico.</p>}
      <ul className={styles.completionPreview}>{preview.cells.map(cell => <li key={JSON.stringify([cell.period, cell.name])}>
        {label(cell.month, cell.name)}: {decision === 'activity' ? 'importe pendiente, ingresar en la hoja'
          : variable === 'receipts' ? 'ingreso ' + (decision === 'zero' ? '0' : raw || 'pendiente') + ' MM CLP'
          : cell.explicitCost ? 'venta 0 y salidas a costo 0 MM CLP; margen no calculable'
          : 'venta ' + (decision === 'zero' ? '0' : raw || 'pendiente') + ' MM CLP; costo por la regla original'}.
      </li>)}</ul>
      {preview.protectedCells.length > 0 && <details><summary>Ver celdas que no se modificarán ({preview.protectedCells.length})</summary>
        <ul className={styles.completionPreview}>{preview.protectedCells.map(cell => <li key={JSON.stringify([cell.month, cell.name])}>
          {label(cell.month, cell.name)}: {cell.value !== undefined && cell.value !== null ? new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }).format(cell.value) + ' MM CLP. ' : ''}{cell.reason}
        </li>)}</ul>
      </details>}
      {warnings.length > 0 && <details><summary>Revisar advertencias de las celdas seleccionadas</summary>
        <ul className={styles.completionPreview}>{warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>
      </details>}
    </div>
    {preview.cells.length > 0 && reviewedToken !== null && !current && <p role="alert">
      Las celdas o referencias cambiaron. Revisa la vista previa antes de confirmar.
      {' '}<button type="button" className={styles.targetButton} onClick={() => review(selection)}>Revisar selección actualizada</button>
    </p>}
    <button type="button" className={styles.targetButton} disabled={!preview.valid || !preview.cells.length || !current}
      onClick={() => {
        if (decision === 'activity') {
          setNotice('No se modificaron importes. Puedes mantener pendiente o ingresar valores en las celdas indicadas de la hoja mensual.'); return;
        }
        dispatch({ type: 'complete-pending', scope: prepared.scope, prepared, selection, reviewedToken: preview.token });
      }}>Aplicar decisión a celdas pendientes</button>
    {notice && <p role="status">{notice}</p>}
    {draft.lastCompletion && <p role="status" aria-label="Resultado de completar pendientes">
      Última aplicación: {draft.lastCompletion.sales} ventas y {draft.lastCompletion.receipts} ingresos completados mediante una decisión explícita;
      {' '}{draft.lastCompletion.costs} salidas a costo cero explícitas. Restaurar mes recupera la base adoptada, la automática vigente o pendiente.
    </p>}
  </details>;
}
