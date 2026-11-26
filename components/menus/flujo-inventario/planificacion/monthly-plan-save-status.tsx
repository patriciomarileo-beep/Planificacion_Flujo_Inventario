'use client';

import { CheckCircle2 } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import type { AnnualInventoryPlan } from '../../../../lib/menus/flujo-inventario/compartido/inventory-annual-plan';
import styles from '../compartido/flujo-inventario.module.css';

function SavedPlanDialog({ plan, dirty }: { plan: AnnualInventoryPlan; dirty: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => element.close();
  }, []);

  return <dialog ref={dialog} className={styles.planSaveDialog} aria-labelledby={titleId} aria-describedby={descriptionId}>
    <CheckCircle2 size={36} aria-hidden="true" />
    <h4 id={titleId}>Cambios guardados correctamente</h4>
    <div id={descriptionId}>
      <p>Se guardaron los {plan.months.length} meses de la Hoja mensual en BigQuery.</p>
      <p className={styles.planSaveDialogScope}>{plan.brand} · {plan.className} · {plan.year}</p>
      <p>{dirty ? 'Tienes nuevas modificaciones posteriores al envío. Debes guardarlas para confirmarlas.'
        : 'La hoja ya muestra las modificaciones guardadas.'}</p>
    </div>
    <form method="dialog"><button autoFocus type="submit" className={styles.planSaveButton}>Aceptar</button></form>
  </dialog>;
}

export function MonthlyPlanSaveStatus({ year, plan, confirmation, saving, dirty, error, onReload }: {
  year: number; plan: AnnualInventoryPlan | null; confirmation?: AnnualInventoryPlan | null;
  saving: boolean; dirty: boolean; error: string | null;
  onReload?: () => void;
}) {
  const date = (value: string) => new Date(value).toLocaleString('es-CL', { timeZone: 'America/Santiago', hourCycle: 'h23' });
  return <div className={styles.planSaveStatus}>
    {!saving && !error && confirmation && <SavedPlanDialog key={confirmation.id} plan={confirmation} dirty={dirty} />}
    {saving ? <p role="status" aria-live="polite" className={styles.planFootnote}>Guardando los cambios en BigQuery…</p>
      : !error && confirmation && <div className={styles.planSaveConfirmation} role="status" aria-live="polite" aria-atomic="true">
        <CheckCircle2 size={21} aria-hidden="true" />
        <div><strong>Cambios guardados correctamente</strong>
          <p>{confirmation.brand} · {confirmation.className} · {confirmation.year} · {confirmation.months.length} meses guardados.</p>
          <p>{dirty ? 'La hoja conserva nuevas modificaciones posteriores al envío. Debes guardarlas para confirmarlas.'
            : 'La hoja ya muestra las modificaciones guardadas.'}</p>
          <small><time dateTime={confirmation.updatedAt}>{date(confirmation.updatedAt)}</time> · {confirmation.updatedBy}</small>
        </div>
      </div>}
    <p className={styles.planFootnote}>{plan
      ? `Último guardado · ${date(plan.updatedAt)} · ${plan.updatedBy}.`
      : 'Sin plan guardado para este año, marca y clase.'}
      {' '}Se guardan los 12 meses de {year}; los valores pendientes se conservan sin completar con ceros.
      {!saving && dirty && ' Hay cambios sin guardar.'}</p>
    {error && <div className={styles.scenarioMissing} role="alert"><p>{error}</p>
      {onReload && <button type="button" className={styles.targetButton} disabled={saving} onClick={onReload}>Volver a consultar el plan guardado</button>}
    </div>}
  </div>;
}
