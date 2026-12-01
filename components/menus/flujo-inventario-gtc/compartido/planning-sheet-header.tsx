'use client';

import type { ReactNode } from 'react';
import styles from './planning-sheet-header.module.css';

/** Presentation slots only: the existing navigation and scenario controls retain their owners. */
export interface PlanningSheetHeaderContent {
  summary: ReactNode;
  information?: ReactNode;
  alerts?: ReactNode;
  reconstructed?: boolean;
}
export function PlanningSheetNavigation({ children }: { children: ReactNode }) {
  return <div className={styles.navigation} data-planning-sheet-navigation>{children}</div>;
}
export function PlanningSheetHeader({ id, year, actions, summary, information, alerts }: PlanningSheetHeaderContent & { id: string; year: number; actions: ReactNode }) {
  return <header className={styles.header} data-planning-sheet-header>
    <div className={styles.heading}><h3 id={id}>Planificación financiera — {year}</h3><div className={styles.actions}>{actions}</div></div>
    <div className={styles.stateRow}>
      <div className={styles.state} data-planning-scenario-state>{summary}</div>
      <details className={styles.information} data-planning-scenario-information>
        <summary>Información del escenario</summary><div className={styles.content}>{information}</div>
      </details>
    </div>
    {alerts && <div className={styles.alerts} data-planning-scenario-alerts>{alerts}</div>}
  </header>;
}
