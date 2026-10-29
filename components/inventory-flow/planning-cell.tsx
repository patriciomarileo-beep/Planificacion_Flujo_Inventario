'use client';

import { useId, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import styles from './inventory-flow.module.css';

interface PlanningCellProps {
  label: string;
  value: string | number;
  origin: string;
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

export function PlanningCell({ label, value, origin, min, max, exactValue, manual = false,
  disabled = false, placeholder = 'Pendiente', onChange, onBlur, onRestore, restoreLabel }: PlanningCellProps) {
  const [focused, setFocused] = useState(false);
  const helpId = useId();
  const number = String(value).trim() === '' ? Number.NaN : Number(value);
  const invalid = !Number.isFinite(number) || (min !== undefined && number < min) || (max !== undefined && number > max);
  const precision = exactValue === null || exactValue === undefined ? ''
    : ` Importe sin redondear: ${new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 }).format(exactValue)} MM CLP.`;
  const explanation = `${origin}.${precision}${manual ? ' Modificado en este escenario.' : ''}${invalid && !disabled ? ' Pendiente: ingresa un valor válido.' : ''}`;

  return <td className={styles.planEditable}>
    <div className={`${styles.planCell} ${focused ? styles.planCellActive : ''} ${onRestore ? styles.planCellWithRestore : ''}`} title={explanation}>
      <input type="number" step="any" inputMode="decimal" lang="es-CL" aria-label={label}
        aria-describedby={helpId} aria-invalid={!disabled && invalid} min={min} max={max} disabled={disabled}
        value={value} placeholder={placeholder} onFocus={() => setFocused(true)}
        onBlur={() => { setFocused(false); onBlur?.(); }} onChange={(event) => onChange(event.target.value)} />
      {!focused && <span className={styles.planCellDisplay} aria-hidden="true">
        {invalid ? placeholder : new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }).format(Object.is(number, -0) ? 0 : number)}
      </span>}
      {manual && <span className={styles.planManualMark} aria-label="Modificado manualmente">•</span>}
      {onRestore && <button className={styles.planCellRestore} type="button" aria-label={restoreLabel} title={restoreLabel}
        onClick={onRestore}><RotateCcw size={11} aria-hidden="true" /></button>}
      <span id={helpId} className={styles.srOnly}>{explanation}</span>
    </div>
  </td>;
}
