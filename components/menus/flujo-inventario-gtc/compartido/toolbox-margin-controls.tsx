'use client';

import { TOOLBOX_MARGIN_LABEL } from '@/lib/menus/flujo-inventario/compartido/inventory-budget';
import type { InventoryBudget, MissingMarginChoice } from '@/lib/menus/flujo-inventario/compartido/inventory-budget';
import styles from './flujo-inventario-gtc.module.css';

interface Props {
  budget: InventoryBudget | null;
  choice: MissingMarginChoice;
  manual: string;
  historical: number | null;
  generalOverride: boolean;
  onChoice: (choice: MissingMarginChoice) => void;
  onManual: (value: string) => void;
  onResetGeneral: () => void;
}

export function ToolboxMarginControls({ budget, choice, manual, historical, generalOverride, onChoice, onManual, onResetGeneral }: Props) {
  const missing = budget?.rows.filter((row) => row.marginStatus !== 'available') ?? [];
  const number = manual.trim() === '' ? null : Number(manual);
  const invalid = number === null || !Number.isFinite(number) || number < 0 || number > 100;
  const format = (value: number) => new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }).format(value);
  return <section className={styles.toolboxMarginPanel} aria-labelledby="gtc-toolbox-margin-title">
    <strong id="gtc-toolbox-margin-title">{TOOLBOX_MARGIN_LABEL}</strong>
    <p>Venta y costo agregados por mes: (venta + costo contable con signo negativo) / venta × 100. No utiliza margen contable ni royalty. Pendiente de validación de Hugo.</p>
    {generalOverride && <p className={styles.targetNotice}>Hay un margen manual general que prevalece sobre las sugerencias. Los márgenes mensuales editados tienen prioridad.
      {' '}<button className={styles.targetButton} type="button" onClick={onResetGeneral}>Restaurar margen general y sugerencias</button>
      <small>Esta acción también restaura la referencia general de los meses puente y 2028–2029; conserva las ediciones mensuales.</small></p>}
    {budget && <p className={styles.planFootnote}>Márgenes calculables: {12 - missing.length}/12 meses.
      {budget.commercialMarginPercent !== null && ` Margen agregado de la fuente: ${format(budget.commercialMarginPercent)}%, calculado sobre los importes anuales.`}</p>}
    {missing.length > 0 && <>
      <p className={styles.targetNotice}>Margen Toolbox no calculable o inválido en {missing.length} meses. Se muestra «No calculable» hasta ingresar un margen mensual o elegir un supuesto explícito.</p>
      <div className={styles.toolboxMarginChoices}>
        <label>Supuesto para meses sin margen Toolbox<select value={choice} onChange={(event) => onChoice(event.target.value as MissingMarginChoice)}>
          <option value="pending">Pendiente / ingresar por mes</option>
          <option value="history" disabled={historical === null}>Usar margen histórico explícitamente</option>
          <option value="manual">Usar margen manual explícito</option>
        </select></label>
        {choice === 'manual' && <label>Margen manual para meses sin referencia, %<input type="number" min={0} max={100} step="any" inputMode="decimal"
          value={manual} aria-invalid={invalid} onChange={(event) => onManual(event.target.value)} placeholder="Ingresar supuesto" /></label>}
      </div>
      {choice === 'history' && <p role="status">Supuesto histórico elegido: {historical === null ? 'No disponible' : `${format(historical)}%`}. No es un margen de Toolbox.</p>}
      {choice === 'manual' && <p role="status">{invalid ? 'Ingrese un margen manual válido entre 0 y 100%.' : `Supuesto manual elegido: ${format(number!)}%. No es un margen de Toolbox.`}</p>}
      <details className={styles.budgetWarnings}><summary>Motivos por mes</summary><ul>{missing.map((row) => <li key={row.month}>Mes {row.month}: {row.marginReason}</li>)}</ul></details>
    </>}
  </section>;
}
