'use client';

import { gtcLabel, GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { usePlanningDisplay } from './planning-display';
import { financialSummarySubtitle, financialSummaryValue } from './planning-financial-summary-presentation';
import type { PlanningFinancialSummary as Summary } from './planning-financial-summary-model';
import styles from './planning-financial-summary.module.css';

export function PlanningFinancialSummary({ summary }: { summary: Summary }) {
  const { moneyDecimals } = usePlanningDisplay();
  const context = [summary.context.brand, summary.context.className, ...[summary.context.gender, summary.context.type].filter(v => v !== GTC_ALL).map(gtcLabel)].join(' / ');
  return <section className={styles.summary} aria-label={(summary.presentation === 'historical' ? 'Indicadores históricos · ' : 'Indicadores financieros anuales · ') + context + ' · ' + summary.period.year}
    data-financial-summary data-summary-state={summary.state} data-summary-context={JSON.stringify(summary.context)}>
    <p className={styles.context}>{context} · {summary.period.year} · {summary.presentation === 'historical' ? 'Acumulados históricos · Hipótesis CLP' : 'Indicadores anuales'}</p>
    {summary.reason && <p className={styles.notice} role={summary.state === 'error' || summary.state === 'incompatible' || summary.state === 'expired' ? 'alert' : 'status'}>{summary.reason}</p>}
    <div className={styles.grid}>
      {summary.indicators.map(indicator => <div key={indicator.id} className={styles.card} data-summary-indicator={indicator.id}
        data-summary-value={indicator.value ?? undefined} data-summary-partial={indicator.partial ?? undefined} data-summary-provisional={indicator.provisional ?? undefined}>
        <span className={styles.label}>{indicator.title}</span>
        <strong className={styles.value} data-summary-display>{financialSummaryValue(indicator, moneyDecimals)}
          {indicator.value !== null && indicator.state === 'available' && <small>{indicator.unit === '%' ? '%' : 'MM CLP'}</small>}
        </strong>
        <span className={styles.subtitle}>{financialSummarySubtitle(indicator, summary)}</span>
        {(indicator.partial || indicator.provisional) && <span className={styles.flags}>
          {indicator.partial && <span>Parcial</span>}{indicator.provisional && <span>Provisional</span>}
        </span>}
      </div>)}
    </div>
    <details className={styles.provenance} data-summary-provenance>
      <summary>{summary.presentation === 'historical' ? 'Procedencia y meses incluidos' : 'Procedencia de los indicadores anuales'}</summary>
      <p>La ausencia de una marca de parcialidad no certifica completitud. Cada indicador conserva su universo y procedencia; los importes de cierre no se suman.</p>
      {summary.indicators.map(indicator => <details key={indicator.id}><summary>{indicator.title}</summary>
        {indicator.pendingReason && <p>{indicator.pendingReason}</p>}
        {indicator.warnings.map((warning,i) => <p key={'w'+i}>{warning}</p>)}
        {indicator.provenance.map((origin,i) => <p key={'p'+i}>{origin}</p>)}
        <p>Revisión: {indicator.revision ?? 'No publicada'}</p>
        {indicator.universe && <p>Universo {indicator.universe.basis}: {indicator.universe.includedIds.length}/{indicator.universe.selectedIds.length} grupos incluidos; no certifica sus insumos.
          {' '}{indicator.universe.membersByMonth.map(m => m.month + '/' + m.year + ': ' + m.ids.length + ' grupos').join(' · ')}</p>}
      </details>)}
    </details>
  </section>;
}
