'use client';

import { useMemo, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { CalendarPlus, Check, Scale, Undo2 } from 'lucide-react';
import { MONTHS } from './demo-data';
import { calculateInventoryTarget, monthKey, previewReceipts, proportionalDistribution, scenarioSignature, semesterMonths, validateDistribution } from './inventory-target-model';
import type { ObjectiveSettings, ReceiptPlanAction, ReceiptPlanState, Semester } from './inventory-target-model';
import { simulateInventory } from './projection-model';
import type { ProjectionContext, ScenarioMonth, SimulationInputs } from './projection-model';
import styles from './flujo-inventario.module.css';

interface InventoryTargetProps {
  year: number;
  months: ScenarioMonth[];
  context: ProjectionContext;
  inputs: SimulationInputs;
  receiptPlan: ReceiptPlanState;
  settings: ObjectiveSettings;
  onSettingsChange: Dispatch<SetStateAction<ObjectiveSettings>>;
  onReceiptAction: Dispatch<ReceiptPlanAction>;
}

const format = (value: number | null, digits = 2) => value === null || !Number.isFinite(value) ? 'Pendiente'
  : new Intl.NumberFormat('es-CL', { maximumFractionDigits: digits }).format(value);
const formatDifference = (value: number | null) => value === null || !Number.isFinite(value) ? 'Pendiente'
  : new Intl.NumberFormat('es-CL', { maximumSignificantDigits: 8 }).format(value === 0 ? 0 : value);
const periodName = (semester: Semester) => semester === 1 ? 'Primer semestre' : 'Segundo semestre';
const dateLabel = (year: number, month: number) => `${MONTHS[month - 1]} ${year}`;

export function InventoryTarget({ year, months, context, inputs, receiptPlan, settings, onSettingsChange, onReceiptAction }: InventoryTargetProps) {
  const [helpMessage, setHelpMessage] = useState<string | null>(null);
  const days = settings.days.trim() === '' ? null : Number(settings.days);
  const target = calculateInventoryTarget(months, year, settings.semester, days);
  const signature = scenarioSignature(months);
  const draft = settings.draft;
  const stale = draft !== null && (draft.signature !== signature || draft.year !== year || draft.semester !== settings.semester || draft.targetDays !== days);
  const validated = draft ? validateDistribution(months, draft) : null;
  const preview = useMemo(() => {
    if (!draft || stale || receiptPlan.application) return null;
    const values = previewReceipts(receiptPlan.values, months, draft);
    if (!values) return null;
    return simulateInventory(context, { ...inputs, receipts: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim() === '' ? Number.NaN : Number(value)])) });
  }, [draft, stale, receiptPlan, months, context, inputs]);
  const previewTarget = preview ? calculateInventoryTarget(preview.months, year, settings.semester, days) : null;
  const application = receiptPlan.application;
  const appliedTarget = application ? calculateInventoryTarget(months, application.year, application.semester, application.targetDays) : null;
  const changedAfterApply = application !== null && application.afterSignature !== signature;
  const ready = year === 2027 && target.errors.length === 0 && target.additional !== null && target.additional > 0;
  const canApply = ready && !stale && validated?.valid && previewTarget?.closing !== null
    && previewTarget?.currentDays !== null && preview !== null && !application;

  const prepareDistribution = () => {
    if (!ready || application || days === null || target.additional === null) return;
    const requested = target.additional;
    setHelpMessage(null);
    onSettingsChange((current) => ({ ...current, draft: {
      year, semester: settings.semester, targetDays: days, requested, signature,
      entries: Object.fromEntries(semesterMonths(year, settings.semester).map((row) => [monthKey(row.year, row.month), { selected: false, amount: '' }])),
    } }));
  };
  const apply = () => {
    if (!canApply || !draft || !preview) return;
    onReceiptAction({ type: 'apply', draft, rows: months, expectedValues: JSON.stringify(receiptPlan.values), afterSignature: scenarioSignature(preview.months) });
  };

  return <details className={styles.targetPanel}>
    <summary><strong>Objetivo de inventario — {periodName(settings.semester)} {year}</strong>
      <small>Simulación con fórmula simplificada. Pendiente de validación financiera y logística.</small></summary>
    <div className={styles.targetBody}>
      {receiptPlan.notice && <p className={styles.targetNotice} role="status">{receiptPlan.notice}</p>}
      {application && appliedTarget && <div className={styles.targetApplication} role="status">
        <strong>Aplicación activa: {periodName(application.semester)} {application.year}</strong>
        <p>Objetivo aplicado: {format(application.targetDays)} días. Días alcanzados actualmente: {format(appliedTarget.currentDays, 6)}.</p>
        <p>Diferencia frente al objetivo: {formatDifference(appliedTarget.currentDays === null ? null : appliedTarget.currentDays - application.targetDays)} días. Los redondeos pueden dejar una diferencia residual.</p>
        {changedAfterApply && <p>El escenario cambió después de aplicar la distribución; los días alcanzados reflejan las ediciones actuales.</p>}
        <button className={styles.targetButton} type="button" onClick={() => onReceiptAction({ type: 'undo' })}><Undo2 size={15} />Deshacer aplicación</button>
        <small>Restaura las recepciones previas. Si editó después alguno de esos meses, conserva esa edición y lo informa al deshacer.</small>
      </div>}
      {year !== 2027 ? <p className={styles.targetNotice}>Esta primera versión permite objetivos para 2027. Seleccione ese año para preparar una distribución.</p> : <>
        <div className={styles.targetControls}>
          <label>Período objetivo<select aria-label="Semestre objetivo" value={settings.semester} onChange={(event) => {
            setHelpMessage(null); onSettingsChange((current) => ({ ...current, semester: Number(event.target.value) as Semester }));
          }}><option value={1}>Primer semestre — enero a junio</option><option value={2}>Segundo semestre — julio a diciembre</option></select></label>
          <label>Días de inventario deseados<input aria-label="Días de inventario objetivo" type="number" min={0} step="any" inputMode="decimal" lang="es-CL"
            value={settings.days} placeholder="Ingresar objetivo" aria-invalid={days !== null && (!Number.isFinite(days) || days < 0)}
            onChange={(event) => { const value = event.target.value; setHelpMessage(null); onSettingsChange((current) => ({ ...current, days: value })); }} /></label>
        </div>
        <p className={styles.targetFormula}>Costo diario = costo proyectado de los seis meses posteriores al cierre / 180. Días estimados = stock final / costo diario. Stock objetivo = días objetivo × costo diario.</p>
        <p className={styles.targetFormula}>Ventana de referencia: {dateLabel(target.reference[0].year, target.reference[0].month)}–{dateLabel(target.reference[5].year, target.reference[5].month)}.
          {' '}Costo total: {format(target.totalCost)} MM CLP; costo diario: {format(target.dailyCost, 6)} MM CLP/día. No corresponde a DIAS_FINAN ni DIAS_COBERT oficial.</p>
        <dl className={styles.targetMetrics}>
          <div><dt>Días estimados actualmente</dt><dd data-testid="target-current-days">{format(target.currentDays, 4)} <small>días</small></dd></div>
          <div><dt>Stock final proyectado</dt><dd>{format(target.closing)} <small>MM CLP</small></dd></div>
          <div><dt>Stock final objetivo</dt><dd data-testid="target-stock">{format(target.targetStock)} <small>MM CLP</small></dd></div>
          <div><dt>Diferencia de inventario</dt><dd>{format(target.difference, 6)} <small>MM CLP</small></dd></div>
          <div><dt>Recepciones adicionales sugeridas</dt><dd data-testid="target-additional">{format(target.additional)} <small>MM CLP</small></dd></div>
          {target.excess !== null && target.excess > 0 && <div><dt>Exceso sobre el objetivo</dt><dd>{format(target.excess)} <small>MM CLP</small></dd></div>}
        </dl>
        {target.closing !== null && target.closing < 0 && <p className={styles.targetNotice}>El escenario tiene stock negativo al cierre. La necesidad incluye recuperar ese déficit; valide su viabilidad logística.</p>}
        {target.excess !== null && target.excess > 0 && <p className={styles.targetNotice}>Existe inventario por encima del objetivo. No se generan recepciones negativas ni se modifican las ya previstas.</p>}
        {target.errors.length > 0 && <ul className={styles.targetErrors} role="status">{target.errors.map((error) => <li key={error}>{error}</li>)}</ul>}
        <button className={styles.targetButton} type="button" disabled={!ready || Boolean(application) || Boolean(draft && !stale)} onClick={prepareDistribution}><CalendarPlus size={15} />Distribuir recepciones</button>

        {draft && !application && <section className={styles.targetDistribution} aria-label="Distribución de recepciones adicionales">
          <h4>Distribución adicional — {periodName(draft.semester)} {draft.year}</h4>
          <p>Monto solicitado: {format(draft.requested)} MM CLP. Se suma a las recepciones existentes. No representa OTB, órdenes de compra ni compromisos con proveedores.</p>
          {stale && <p className={styles.targetNotice} role="alert">La distribución quedó obsoleta por cambios en el escenario o el objetivo. Pulse “Distribuir recepciones” para preparar una nueva.</p>}
          <div className={styles.tableScroll}><table className={`${styles.table} ${styles.targetTable}`}>
            <thead><tr><th>Mes de recepción</th><th>Ya previsto, MM CLP</th><th>Adicional, MM CLP</th><th>Nuevo total, MM CLP</th></tr></thead>
            <tbody>{semesterMonths(draft.year, draft.semester).map((date) => {
              const key = monthKey(date.year, date.month);
              const row = months.find((row) => row.year === date.year && row.month === date.month);
              const entry = draft.entries[key] ?? { selected: false, amount: '' };
              const raw = entry.amount.trim() === '' ? null : Number(entry.amount);
              const available = row?.phase === 'projection' && row.receipts !== null && row.closing !== null;
              return <tr key={key}><th scope="row"><label className={styles.targetMonth}><input type="checkbox" aria-label={`Recibir adicional ${dateLabel(date.year, date.month)}`}
                disabled={stale || !available} checked={entry.selected} onChange={(event) => { const selected = event.target.checked;
                  onSettingsChange((current) => current.draft ? ({ ...current, draft: { ...current.draft, entries: { ...current.draft.entries, [key]: { ...entry, selected } } } }) : current);
                }} />{dateLabel(date.year, date.month)}</label></th>
                <td>{format(row?.receipts ?? null)}</td>
                <td><input type="number" className={styles.scenarioInput} min={0} step="0.01" inputMode="decimal" lang="es-CL" aria-label={`Recepción adicional ${dateLabel(date.year, date.month)} en MM CLP`}
                  disabled={stale || !entry.selected || !available} value={entry.amount} placeholder="Asignar monto"
                  onChange={(event) => { const amount = event.target.value;
                    onSettingsChange((current) => current.draft ? ({ ...current, draft: { ...current.draft, entries: { ...current.draft.entries, [key]: { ...entry, amount } } } }) : current);
                  }} /></td>
                <td>{format(row?.receipts !== null && row?.receipts !== undefined && (!entry.selected || (raw !== null && Number.isFinite(raw) && raw >= 0))
                  ? row.receipts + (entry.selected ? raw! : 0) : null)}</td></tr>;
            })}</tbody>
          </table></div>
          <button className={styles.targetButton} type="button" disabled={stale} onClick={() => {
            const entries = proportionalDistribution(months, draft);
            if (!entries) { setHelpMessage('Seleccione meses con recepciones previstas positivas para ponderar, o asigne los montos manualmente.'); return; }
            setHelpMessage(null); onSettingsChange((current) => current.draft ? ({ ...current, draft: { ...current.draft, entries } }) : current);
          }}><Scale size={15} />Sugerir proporcionalmente</button>
          <p className={styles.targetFormula}>Ayuda matemática opcional: pondera por las recepciones ya previstas en los meses seleccionados. No modela embarques, plazos ni retrasos.</p>
          {helpMessage && <p role="status" className={styles.targetNotice}>{helpMessage}</p>}
          <p className={styles.targetAssigned}>Total asignado: <strong>{format(validated?.assigned ?? null)} MM CLP</strong>. Diferencia por asignar: {format(validated?.remaining ?? null)} MM CLP.</p>
          {!stale && validated && validated.errors.length > 0 && <ul className={styles.targetErrors} role="status">{validated.errors.map((error) => <li key={error}>{error}</li>)}</ul>}
          {previewTarget && <div className={styles.targetPreview} role="status">
            <strong>Previsualización; todavía sin aplicar</strong>
            <p>Cierre: {format(target.closing)} → {format(previewTarget.closing)} MM CLP. Días: {format(target.currentDays, 4)} → {format(previewTarget.currentDays, 4)}.</p>
            <p>Diferencia prevista frente al objetivo: {formatDifference(previewTarget.currentDays === null || days === null ? null : previewTarget.currentDays - days)} días.</p>
          </div>}
          <button className={styles.targetButton} type="button" disabled={!canApply} onClick={apply}><Check size={15} />Aplicar al escenario</button>
        </section>}
      </>}
    </div>
  </details>;
}
