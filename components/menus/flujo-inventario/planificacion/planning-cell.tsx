'use client';

import { useId, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { usePlanningDisplay } from '../compartido/planning-display';
import { formatPlanningMargin, formatPlanningMoney, formatPlanningPercent, planningEditValue } from '../compartido/planning-number-format';
import styles from '../compartido/flujo-inventario.module.css';

export interface PlanningCellProps {
  label: string;
  monthLabel?: string;
  unit?: 'money' | 'percent' | 'margin' | 'days';
  value: string | number;
  origin: string;
  originData?: 'REAL';
  min?: number;
  max?: number;
  exactValue?: number | null;
  manual?: boolean;
  disabled?: boolean;
  placeholder?: string;
  error?: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  onRestore?: () => void;
  restoreLabel?: string;
}

export function PlanningCell({ label, monthLabel, unit = 'money', value, origin, originData, min, max, exactValue, manual = false,
  disabled = false, placeholder = 'Pendiente', error, onChange, onBlur, onRestore, restoreLabel }: PlanningCellProps) {
  const [focused, setFocused] = useState(false);
  const { moneyDecimals } = usePlanningDisplay();
  const sourceValue = planningEditValue(value, exactValue, manual);
  const defaultedZero = !manual && !error && (String(sourceValue).trim() === '' || !Number.isFinite(Number(sourceValue)));
  const editValue = defaultedZero ? 0 : sourceValue;
  const helpId = useId();
  const number = String(editValue).trim() === '' ? Number.NaN : Number(editValue);
  const invalid = Boolean(error) || !Number.isFinite(number) || (min !== undefined && number < min) || (max !== undefined && number > max);
  const precision = exactValue === null || exactValue === undefined ? ''
    : unit === 'days' ? ` Valor sin redondear: ${new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 }).format(exactValue)} días.`
    : ` Importe sin redondear: ${new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 }).format(exactValue)} MM CLP.`;
  const actual = originData === 'REAL' && !manual && !invalid && !defaultedZero;
  const explanation = `${actual ? 'Dato real · ORIGEN_DATO = REAL. ' : ''}${origin}.${precision}${defaultedZero ? ' Sin datos suficientes: se muestra 0 por criterio de Hoja mensual.' : ''}${manual ? ' Modificado en este escenario.' : ''}${error ? ' ' + error : invalid && !disabled ? ' Pendiente: ingresa un valor válido.' : ''}`;

  return <td data-planning-cell data-defaulted-zero={defaultedZero || undefined} data-period-label={monthLabel} tabIndex={-1} data-origin-data={actual ? 'REAL' : undefined} className={[styles.planEditable, actual ? styles.planActualCell : ''].filter(Boolean).join(' ')}>
    <div className={`${styles.planCell} ${focused ? styles.planCellActive : ''} ${onRestore ? styles.planCellWithRestore : ''} ${unit === 'percent' ? styles.planCellPercent : ''}`} title={explanation}>
      <input type="number" step="any" inputMode="decimal" lang="es-CL" aria-label={label}
        aria-describedby={helpId} aria-invalid={!disabled && invalid} min={min} max={max} disabled={disabled}
        value={editValue} placeholder={placeholder} onFocus={() => setFocused(true)}
        onBlur={event => { event.currentTarget.removeAttribute('data-planning-editing'); setFocused(false); onBlur?.(); }} onChange={(event) => onChange(event.target.value)} />
      {!focused && <span className={styles.planCellDisplay} aria-hidden="true">
        <span className={styles.planCellNumber}>{invalid ? placeholder : unit === 'money' ? formatPlanningMoney(number, moneyDecimals) : unit === 'days' ? new Intl.NumberFormat('es-CL', { maximumFractionDigits: 0 }).format(number) : unit === 'margin' ? formatPlanningMargin(number) : formatPlanningPercent(number)}</span>
      </span>}
      {unit === 'percent' && (!invalid || focused) && <span className={styles.planCellPercentUnit} aria-hidden="true">%</span>}
      {manual && <span className={styles.planManualMark} aria-label="Modificado manualmente">•</span>}
      {onRestore && <button className={styles.planCellRestore} type="button" aria-label={restoreLabel} title={restoreLabel}
        onClick={onRestore}><RotateCcw size={11} aria-hidden="true" /></button>}
      <span id={helpId} className={styles.srOnly}>{explanation}</span>
    </div>
  </td>;
}
