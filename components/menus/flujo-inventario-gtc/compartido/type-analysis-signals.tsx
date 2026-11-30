import { ArrowDownToLine, ArrowUpToLine, CircleMinus, Clock3, Info, Layers, PackageOpen, TrendingDown, TriangleAlert } from 'lucide-react';
import type { TypeAnalysisRow } from './intermediate-type-analysis-model';
import type { AnalysisSignalItem, CommonAnalysisSignals, SignalIcon } from './type-analysis-signals-presentation';
import { presentTypeAnalysisSignals } from './type-analysis-signals-presentation';
import styles from './type-analysis-signals.module.css';

const icons = { decline: TrendingDown, margin: CircleMinus, stock: PackageOpen, shortfall: TriangleAlert,
  below: ArrowDownToLine, above: ArrowUpToLine, information: Info, pending: Clock3, partial: Layers } satisfies Record<SignalIcon, typeof Info>;
function SignalList({items, secondary=false}: {items: AnalysisSignalItem[]; secondary?: boolean}) {
  return <ul className={secondary ? styles.secondary : styles.primary} aria-label={secondary ? 'Calidad de información' : 'Señales comerciales y de inventario'}>
    {items.map(signal => { const Icon=icons[signal.icon]; return <li key={signal.kind+signal.id} data-tone={signal.tone}
      data-analysis-signal={signal.kind === 'signal' ? signal.id : undefined}
      data-analysis-quality={signal.kind === 'quality' ? signal.id : undefined}>
      <Icon size={12} aria-hidden="true" /><span>{signal.label}</span>
    </li>; })}
  </ul>;
}
export function TypeAnalysisSignals({row,common,describedBy}: {row: TypeAnalysisRow; common?: CommonAnalysisSignals; describedBy?: string}) {
  const signals=presentTypeAnalysisSignals(row,common);
  return <div className={styles.signals} aria-describedby={signals.grouped.length ? describedBy : undefined} data-type-signals>
    {signals.primary.length > 0 && <SignalList items={signals.primary} />}
    {signals.quality.length > 0 && <SignalList items={signals.quality} secondary />}
    {!signals.primary.length && !signals.quality.length && <span className={styles.empty} aria-label="Sin señales particulares visibles">—</span>}
  </div>;
}
/** The expanded detail always contains every original signal and quality flag, including grouped ones. */
export function TypeAnalysisSignalsDetail({row}: {row: TypeAnalysisRow}) {
  return <section className={styles.detail} aria-label="Señales y calidad de información" data-analysis-signals-detail>
    <strong>Señales y calidad de información</strong><TypeAnalysisSignals row={row} />
  </section>;
}
