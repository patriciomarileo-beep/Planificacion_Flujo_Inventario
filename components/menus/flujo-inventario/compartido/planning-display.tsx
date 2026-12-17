'use client';

import { createContext, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { MoneyDecimals } from './planning-number-format';
import styles from './flujo-inventario.module.css';

interface PlanningDisplaySettings {
  moneyDecimals: MoneyDecimals;
  setMoneyDecimals: (decimals: MoneyDecimals) => void;
  missingAsZero: boolean;
}
const PlanningDisplayContext = createContext<PlanningDisplaySettings | null>(null);

export function PlanningDisplayProvider({ children }: { children: ReactNode }) {
  const [moneyDecimals, setMoneyDecimals] = useState<MoneyDecimals>(0);
  const settings = useMemo(() => ({ moneyDecimals, setMoneyDecimals, missingAsZero: true }), [moneyDecimals]);
  return <PlanningDisplayContext.Provider value={settings}>{children}</PlanningDisplayContext.Provider>;
}
// Keep the shared decimal preference; only this view changes missing-data presentation.
export function PlanningPendingDataProvider({ children }: { children: ReactNode }) {
  const display = usePlanningDisplay();
  const settings = useMemo(() => ({ ...display, missingAsZero: false }), [display]);
  return <PlanningDisplayContext.Provider value={settings}>{children}</PlanningDisplayContext.Provider>;
}
export function usePlanningDisplay(): PlanningDisplaySettings {
  const settings = useContext(PlanningDisplayContext);
  if (!settings) throw new Error('Planning display requires its module provider.');
  return settings;
}
export function PlanningDecimalsControl() {
  const { moneyDecimals, setMoneyDecimals } = usePlanningDisplay();
  return <div className={styles.planDecimals} role="group" aria-label="Decimales de importes monetarios">
    <span>Decimales:</span>
    {([0, 2] as const).map((decimals) => <button key={decimals} type="button"
      aria-label={decimals + ' decimales'} aria-pressed={moneyDecimals === decimals}
      title={'Mostrar ' + decimals + ' decimales; solo cambia la presentación de importes monetarios'}
      onClick={() => setMoneyDecimals(decimals)}>{decimals}</button>)}
  </div>;
}
