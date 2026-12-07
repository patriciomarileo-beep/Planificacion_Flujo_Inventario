'use client';

import { useId, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { usePlanningDisplay } from './planning-display';
import { formatPlanningMargin, formatPlanningMoney, formatPlanningPercent, planningEditValue } from './planning-number-format';
import styles from './flujo-inventario-gtc.module.css';

export interface PlanningCellProps {
  financialAppearance?: boolean;
  historicalAppearance?: boolean;
  label: string;
  unit?: 'money' | 'percent' | 'margin' | 'days';
  value: string | number;
  origin: string;
  status?: string;
  min?: number;
  max?: number;
  exactValue?: number | null;
  manual?: boolean;
  disabled?: boolean;
  placeholder?: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  onCancel?: () => void;
  onConfirm?: () => void;
  onRestore?: () => void;
  restoreLabel?: string;
}

export function PlanningCell({ historicalAppearance = false, financialAppearance = false, status, label, unit = 'money', value, origin, min, max, exactValue, manual = false,
  disabled = false, placeholder = 'Pendiente', onChange, onBlur, onRestore, restoreLabel, onCancel, onConfirm }: PlanningCellProps) {
  const [focused, setFocused] = useState(false);
  const { moneyDecimals } = usePlanningDisplay();
  const editValue = planningEditValue(value, exactValue, manual);
  const helpId = useId();
  const number = String(editValue).trim() === '' ? Number.NaN : Number(editValue);
  const invalid = !Number.isFinite(number) || (min !== undefined && number < min) || (max !== undefined && number > max);
  const precision = exactValue === null || exactValue === undefined ? ''
    : ` Importe sin redondear: ${new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 }).format(exactValue)} ${unit==='days'?'días':'MM CLP'}.`;
  const explanation = `${origin}.${precision}${manual ? ' Modificado en este escenario.' : ''}${invalid && !disabled ? ' Pendiente: ingresa un valor válido.' : ''}`;

  return <td data-financial-historical={financialAppearance && historicalAppearance && !invalid || undefined} data-financial-empty={financialAppearance && invalid || undefined} data-financial-negative={financialAppearance && unit === 'percent' && !invalid && number < 0 || undefined} className={styles.planEditable}>
    <div className={`${styles.planCell} ${focused ? styles.planCellActive : ''} ${onRestore ? styles.planCellWithRestore : ''}`} title={explanation}>
      <input type="number" step="any" inputMode="decimal" lang="es-CL" aria-label={label}
        aria-describedby={helpId} aria-invalid={!disabled && invalid} min={min} max={max} disabled={disabled}
        value={editValue} placeholder={placeholder} onFocus={() => setFocused(true)}
        onKeyDown={event=>{if(event.key==='Escape'&&onCancel){event.preventDefault();onCancel();}if(event.key==='Enter'&&onConfirm){event.preventDefault();onConfirm();}}}
        onBlur={() => { setFocused(false); onBlur?.(); }} onChange={(event) => onChange(event.target.value)} />
      {!focused && <span className={styles.planCellDisplay} aria-hidden="true">
        <span data-financial-value={financialAppearance || undefined} className={styles.planCellNumber}>{invalid ? placeholder : unit === 'money' || unit === 'days' ? formatPlanningMoney(number, moneyDecimals) : unit === 'margin' ? formatPlanningMargin(number) : formatPlanningPercent(number)}</span>
      </span>}
      {manual && <span className={styles.planManualMark} aria-label="Modificado manualmente">•</span>}
      {onRestore && <button className={styles.planCellRestore} type="button" aria-label={restoreLabel} title={restoreLabel}
        onClick={onRestore}><RotateCcw size={11} aria-hidden="true" /></button>}
      <span id={helpId} className={styles.srOnly}>{explanation}</span>
    </div>
    {status && <small data-cell-status>{status}</small>}
  </td>;
}
