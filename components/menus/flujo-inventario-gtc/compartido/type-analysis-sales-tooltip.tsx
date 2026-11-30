import { Info, TriangleAlert } from 'lucide-react';
import type { SalesComparisonLine, SalesComparisonPresentation } from './type-analysis-sales-presentation';
import { formatCommercialComparisonMoney } from './type-analysis-sales-presentation';
import styles from './type-analysis-sales-cell.module.css';

/** Structured view only: signs and amounts are taken from the existing presentation contract. */
export function TypeAnalysisSalesTooltip({ presentation: p }: { presentation: SalesComparisonPresentation }) {
  const sales = p.lines.filter(line => ['visible', 'reference', 'current'].includes(line.key));
  const changes = p.lines.filter(line => ['difference', 'variation'].includes(line.key));
  const tone = (line: SalesComparisonLine) => line.value === null ? 'pending' : line.value < 0 ? 'negative' : line.value > 0 ? 'positive' : 'neutral';
  return <section aria-label={p.title} data-commercial-tooltip>
    <header className={styles.tooltipHeading}>
      <strong>{p.name}</strong>
      <span>{p.period} · Comparación interanual</span>
    </header>
    <dl className={styles.tooltipSales} data-tooltip-section="sales">
      {sales.map(line => <div key={line.key}>
        <dt>{line.label}<span>{p.period} · {line.key === 'reference' ? p.referenceYear ?? 'Año no disponible' : p.currentYear}</span></dt>
        <dd data-tooltip-amount={line.key} data-comparison-value={line.value ?? undefined} data-pending={line.value === null || undefined}>
          <strong>{line.value === null ? line.text : formatCommercialComparisonMoney(line.value)}</strong>
          {line.value !== null && <span>MM CLP</span>}
        </dd>
      </div>)}
    </dl>
    <dl className={styles.tooltipChanges} data-tooltip-section="changes">
      {changes.map(line => <div key={line.key}>
        <dt>{line.key === 'difference' ? 'Diferencia MM CLP' : line.label}</dt>
        <dd data-tooltip-amount={line.key} data-comparison-value={line.value ?? undefined} data-tone={tone(line)}>
          {line.key === 'difference' && line.value !== null ? formatCommercialComparisonMoney(line.value) : line.text}
        </dd>
      </div>)}
    </dl>
    <footer className={styles.tooltipNotes} data-tooltip-section="provenance">
      <p><Info aria-hidden="true" /><span>{p.source}</span></p>
      {p.notices.length > 0 && <div className={styles.tooltipWarnings} data-tooltip-warnings>
        {p.notices.map((notice, i) => <p key={i}><TriangleAlert aria-hidden="true" /><span>{notice}</span></p>)}
      </div>}
    </footer>
  </section>;
}
