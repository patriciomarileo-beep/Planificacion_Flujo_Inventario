'use client';

import { useState } from 'react';
import { gtcLabel } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { DetailedDraft, DetailedScope } from './detailed-planning-model';
import type { GtcHistoryResponse } from './gtc-history-model';
import { gtcHistoryKey } from './gtc-history-model';
import { defaultHistoricalMonths, historicalSuggestion } from './historical-planning-base';
import type { HistoricalPlanField } from './historical-planning-base';
import { MONTHS } from './demo-data';
import { MonthlyPlanningReferenceRow } from './monthly-planning-grid';
import type { MonthlyReferenceRow } from './monthly-planning-grid';
import styles from './flujo-inventario-gtc.module.css';

interface Props {
  scope: DetailedScope;
  data: GtcHistoryResponse | null;
  draft?: DetailedDraft;
  onApply: (months: number[], replaceExisting: boolean, acknowledgeWarnings: boolean) => void;
  onUndo: () => void;
}
export function HistoricalPlanBase({ scope, data, draft, onApply, onUndo }: Props) {
  const [review, setReview] = useState<{ key: string; months: number[]; replace: boolean; acknowledge: boolean } | null>(null);
  const key = data ? JSON.stringify([gtcHistoryKey(data.filters), data.sourceModifiedAt, data.snapshotTime, scope]) : '';
  const choice = review?.key === key ? review : { key, months: defaultHistoricalMonths(scope, data), replace: false, acknowledge: false };
  const suggestions = Array.from({ length: 12 }, (_, i) => historicalSuggestion(scope, data, i + 1));
  const count = suggestions.filter(s => !draft?.businessMonths?.[s.month] && choice.months.includes(s.month) && s.valid && (!s.warnings.length || choice.acknowledge))
    .reduce((n, s) => n + (['sales', 'margin'] as const).filter(field => choice.replace || draft?.months[s.month]?.[field] === undefined).length, 0);
  return <section className={styles.projectionOrigin} aria-label="Base histórica de planificación" data-gtc-history-base>
    <strong>Referencias para construir el plan</strong>
    <p>Histórico observado → sugerencia sin crecimiento → planificado solo al adoptar. No es presupuesto aprobado.
      {' '}Se trasladan venta y margen al mismo mes calendario; ingresos, ajustes y stock inicial siguen siendo decisiones explícitas.</p>
    {data ? <>
      <small>{gtcLabel(data.filters.collection)} / {gtcLabel(data.filters.gender)} / {gtcLabel(data.filters.type)} · Movimiento {data.filters.year} → plan {scope.year}.
        {' '}Por defecto: meses de la temporada comercial con datos válidos y sin advertencias. Verano cruza dos años; cada consulta cubre únicamente su año de movimiento.</small>
      <details className={styles.projectionReferences}>
        <summary>Revisar meses, advertencias y reemplazo</summary>
        <fieldset className={styles.gtcAdoptionMonths}><legend>Meses a incorporar</legend>
          {suggestions.map(s => <label key={s.month} title={s.warnings.join(' ')}>
            <input type="checkbox" aria-label={'Incorporar ' + MONTHS[s.month - 1]} disabled={!s.valid}
              checked={choice.months.includes(s.month)} onChange={event => setReview({ ...choice,
                months: event.target.checked ? [...choice.months, s.month] : choice.months.filter(m => m !== s.month) })} />
            <span>{MONTHS[s.month - 1]} · {!s.present ? 'Sin referencia' : !s.valid ? 'No utilizable' : s.warnings.length ? 'Requiere revisión'
              : s.inSeason ? 'Temporada' : 'Fuera de temporada'}</span>
          </label>)}
        </fieldset>
        <label className={styles.gtcAdoptionOption}><input type="checkbox" checked={choice.acknowledge}
          onChange={event => setReview({ ...choice, acknowledge: event.target.checked })} />
          Utilizar los meses advertidos que he seleccionado, incluido septiembre 2026 si corresponde. Conozco las incidencias de repetición; no se corrigen los importes.</label>
        <label className={styles.gtcAdoptionOption}><input type="checkbox" checked={choice.replace}
          onChange={event => setReview({ ...choice, replace: event.target.checked })} />
          Reemplazar explícitamente ventas y márgenes ya definidos en los meses seleccionados.</label>
      </details>
      <button type="button" className={styles.targetButton} disabled={count === 0}
        onClick={() => onApply(choice.months, choice.replace, choice.acknowledge)}>Utilizar referencias históricas como base</button>
      <small>{count} valores de venta/margen disponibles para adoptar. Se conservan las ediciones existentes, incluso los campos borrados, salvo reemplazo explícito.
        {' '}Los meses sin registros no se completan con cero. Los meses planificados por negocio se conservan; restaure el mes antes de sustituirlos por una base histórica directa.</small>
    </> : <p role="status">Sin referencia disponible para adoptar. Seleccione una referencia válida y espere su lectura; el plan local permanece conservado.</p>}
    {draft?.lastHistoryApplication && <>
      <small role="status">Base adoptada en {draft.lastHistoryApplication.patches.length} valores. {draft.lastHistoryApplication.skipped} valores o meses conservados o excluidos.
        {' '}Puede editar cualquier supuesto. Deshacer restaura lo anterior y conserva las ediciones manuales posteriores.</small>
      <button type="button" className={styles.targetButton} onClick={onUndo}>Deshacer última base histórica</button>
    </>}
  </section>;
}

export function HistoricalSuggestionRows({ scope, data, field, draft }: { scope: DetailedScope; data: GtcHistoryResponse | null; field: HistoricalPlanField; draft?: DetailedDraft }) {
  const source = data ? `${gtcLabel(data.filters.collection)} / ${gtcLabel(data.filters.gender)} / ${gtcLabel(data.filters.type)} · Movimiento ${data.filters.year}` : 'Sin referencia disponible';
  const rows: MonthlyReferenceRow[] = (['observed', 'suggested'] as const).map(kind => ({
    id: `${field}-${kind}`, label: kind === 'observed' ? `Histórico ${data?.filters.year ?? ''}`.trim() : `Sugerido ${scope.year}`,
    note: kind === 'observed' ? 'Observado · Transaccional' : 'Propuesta · Sin crecimiento',
    description: source + '. No es presupuesto aprobado. Las sugerencias no intervienen en los cálculos hasta su adopción explícita.',
    cells: Array.from({ length: 12 }, (_, i) => {
      const s = historicalSuggestion(scope, data, i + 1);
      const observed = field === 'sales' ? s.row?.sales : s.row?.margin;
      const origin = draft?.historyOrigins?.[i + 1]?.[field];
      const adopted = origin && data && origin.sourceYear === data.filters.year && origin.sourceModifiedAt === data.sourceModifiedAt
        && (['collection', 'gender', 'type'] as const).every(dimension => origin.reference[dimension] === data.filters[dimension]);
      const amount = kind === 'observed' ? s.present ? observed ?? null : null : s.valid ? s[field] : null;
      return { kind: 'value' as const, value: amount, unit: field === 'margin' ? 'margin' as const : 'money' as const,
        emptyLabel: !s.present ? 'Sin referencia' : 'No utilizable',
        provenance: `${source}. ${MONTHS[i]} ${data?.filters.year ?? ''} → ${MONTHS[i]} ${scope.year}. Fuente: ${data?.table ?? 'pendiente'}. `
          + `Versión: ${data?.sourceModifiedAt ?? 'pendiente'}. ${s.warnings.join(' ')} `
          + (kind === 'observed' ? 'Valor observado, solo lectura.' : adopted ? 'Referencia adoptada; el valor planificado permanece editable.' : 'Sugerido sin crecimiento; todavía no adoptado.'),
        warning: s.present ? s.warnings.length ? 'Revisar advertencia' : kind === 'suggested' ? adopted ? 'Adoptado' : s.inSeason ? 'Sugerido' : 'Fuera temporada' : 'Referencia disponible' : undefined };
    }),
    // A proposal is not an annual/semester plan. Keep its totals explicitly unadopted.
    periodCells: kind === 'suggested' ? Object.fromEntries([1, 2, 'year'].map(period => [period,
      { kind: 'value' as const, value: null, provenance: 'Los totales financieros usan únicamente supuestos adoptados o manuales.', emptyLabel: 'No adoptado' }])) : undefined,
    semester: kind === 'observed' ? field === 'sales' ? { rule: 'sum', values: Array.from({ length: 12 }, (_, i) => {
      const s = historicalSuggestion(scope, data, i + 1); return { month: i + 1, value: s.present ? s.row?.sales ?? null : null };
    }) } : { rule: 'margin', sales: Array.from({ length: 12 }, (_, i) => {
      const s = historicalSuggestion(scope, data, i + 1); return { month: i + 1, value: s.present ? s.row?.sales ?? null : null };
    }), cost: Array.from({ length: 12 }, (_, i) => {
      const s = historicalSuggestion(scope, data, i + 1); return { month: i + 1, value: s.present ? s.row?.cost ?? null : null };
    }) } : undefined,
  }));
  return <>{rows.map(row => <MonthlyPlanningReferenceRow key={row.id} row={row} />)}</>;
}
