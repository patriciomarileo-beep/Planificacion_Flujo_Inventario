'use client';

import { useId, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { usePlanningDisplay } from '../compartido/planning-display';
import { formatPlanningMargin, formatPlanningMoney, formatPlanningPercent, planningEditValue } from '../compartido/planning-number-format';
import styles from '../compartido/flujo-inventario.module.css';

export interface PlanningCellProps {
  label: string;
  monthLabel?: string;
  unit?: 'money' | 'percent' | 'margin';
  value: string | number;
  origin: string;
  originData?: 'REAL';
  min?: number;
  max?: number;
  exactValue?: number | null;
  manual?: boolean;
  disabled?: boolean;
  placeholder?: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  onRestore?: () => void;
  restoreLabel?: string;
}

export function PlanningCell({ label, monthLabel, unit = 'money', value, origin, originData, min, max, exactValue, manual = false,
  disabled = false, placeholder = 'Pendiente', onChange, onBlur, onRestore, restoreLabel }: PlanningCellProps) {
  const [focused, setFocused] = useState(false);
  const { moneyDecimals } = usePlanningDisplay();
  const editValue = planningEditValue(value, exactValue, manual);
  const helpId = useId();
  const number = String(editValue).trim() === '' ? Number.NaN : Number(editValue);
  const invalid = !Number.isFinite(number) || (min !== undefined && number < min) || (max !== undefined && number > max);
  const precision = exactValue === null || exactValue === undefined ? ''
    : ` Importe sin redondear: ${new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 }).format(exactValue)} MM CLP.`;
  const actual = originData === 'REAL' && !manual && !invalid;
  const explanation = `${actual ? 'Dato real · ORIGEN_DATO = REAL. ' : ''}${origin}.${precision}${manual ? ' Modificado en este escenario.' : ''}${invalid && !disabled ? ' Pendiente: ingresa un valor válido.' : ''}`;

  return <td data-planning-cell data-period-label={monthLabel} tabIndex={-1} data-origin-data={actual ? 'REAL' : undefined} className={[styles.planEditable, actual ? styles.planActualCell : ''].filter(Boolean).join(' ')}>
    <div className={`${styles.planCell} ${focused ? styles.planCellActive : ''} ${onRestore ? styles.planCellWithRestore : ''}`} title={explanation}>
      <input type="number" step="any" inputMode="decimal" lang="es-CL" aria-label={label}
        aria-describedby={helpId} aria-invalid={!disabled && invalid} min={min} max={max} disabled={disabled}
        value={editValue} placeholder={placeholder} onFocus={() => setFocused(true)}
        onBlur={event => { event.currentTarget.removeAttribute('data-planning-editing'); setFocused(false); onBlur?.(); }} onChange={(event) => onChange(event.target.value)} />
      {!focused && <span className={styles.planCellDisplay} aria-hidden="true">
        <span className={styles.planCellNumber}>{invalid ? placeholder : unit === 'money' ? formatPlanningMoney(number, moneyDecimals) : unit === 'margin' ? formatPlanningMargin(number) : formatPlanningPercent(number)}</span>
      </span>}
      {manual && <span className={styles.planManualMark} aria-label="Modificado manualmente">•</span>}
      {onRestore && <button className={styles.planCellRestore} type="button" aria-label={restoreLabel} title={restoreLabel}
        onClick={onRestore}><RotateCcw size={11} aria-hidden="true" /></button>}
      <span id={helpId} className={styles.srOnly}>{explanation}</span>
    </div>
  </td>;
}
