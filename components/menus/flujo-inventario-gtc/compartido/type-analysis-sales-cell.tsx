'use client';

import { useId, useMemo } from 'react';
import type { ReactNode } from 'react';
import type { IntermediateSalesComparison } from './intermediate-sales-comparison';
import { usePlanningCellTooltip } from './planning-cell-tooltip';
import { typeAnalysisSalesPresentation } from './type-analysis-sales-presentation';
import { TypeAnalysisSalesTooltip } from './type-analysis-sales-tooltip';
import styles from './type-analysis-sales-cell.module.css';

interface Props { name: string; comparison: IntermediateSalesComparison | null; children: ReactNode }
/** Existing table value remains untouched; this cell only provides the opted-in comparison interaction. */
export function TypeAnalysisSalesCell({ name, comparison, children }: Props) {
  const tooltip = usePlanningCellTooltip(), key = useId();
  const presentation = useMemo(() => comparison ? typeAnalysisSalesPresentation(comparison, name) : null, [comparison, name]);
  const enabled = !!tooltip?.enabled && !!presentation;
  const show = (anchor: HTMLTableCellElement) => { if (enabled && presentation) tooltip?.show(anchor, key, presentation.text, { content: <TypeAnalysisSalesTooltip presentation={presentation} />, className: styles.commercialTooltip }); };
  return <td data-analysis-metric="sales" data-sales-tooltip-enabled={enabled || undefined} className={styles.salesCell}
    tabIndex={enabled ? 0 : undefined} aria-label={enabled ? presentation!.title + '. Consultar comparación comercial.' : undefined}
    aria-describedby={tooltip?.activeKey === key ? tooltip.id : undefined}
    onPointerEnter={event => { if (event.pointerType !== 'touch') show(event.currentTarget); }}
    onPointerLeave={() => { if (enabled) tooltip?.leave(); }} onFocus={event => show(event.currentTarget)}
    onBlur={() => { if (enabled) tooltip?.leave(); }} onClick={event => show(event.currentTarget)}
    onKeyDown={event => {
      if (!enabled) return;
      if (event.key === 'Escape') tooltip?.dismiss();
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); show(event.currentTarget); }
      if (tooltip?.activeKey === key && ['ArrowDown','ArrowUp','PageDown','PageUp','Home','End'].includes(event.key)) { event.preventDefault(); tooltip.scroll(event.key); }
    }}>{children}</td>;
}

/** Same presentation as the tooltip, available even when automatic explanations are disabled. */
export function TypeAnalysisSalesDetail({ name, comparison }: Omit<Props, 'children'>) {
  const p = useMemo(() => comparison ? typeAnalysisSalesPresentation(comparison, name) : null, [comparison, name]);
  if (!comparison || !p) return <p>Comparación comercial no disponible para este contexto.</p>;
  return <section className={styles.comparison} aria-label="Comparación comercial" data-sales-comparison-detail>
    <strong>{p.title}</strong><dl className={styles.amounts}>{p.lines.map(line => <div key={line.key}>
      <dt>{line.label}</dt><dd data-sales-comparison={line.key} data-comparison-value={line.value ?? undefined}>{line.text}</dd>
    </div>)}</dl><p>{p.unitLabel} {p.source}</p>{p.notices.map((notice,i) => <p key={i}>{notice}</p>)}
    <details><summary>Comparación comercial · Procedencia completa</summary>
      {comparison.provenance.map((text,i)=><p key={'p'+i}>{text}</p>)}{comparison.warnings.map((text,i)=><p key={'w'+i}>{text}</p>)}
      <p>Referencia: {comparison.referenceSource?.table ?? 'Pendiente'} · Revisión: {comparison.referenceSource?.revision ?? 'Pendiente'}</p>
      {comparison.membersByMonth.map(m=><p key={m.year+'-'+m.month}>{m.month}/{m.year}: {m.ids.length} miembros comparables · {m.ids.join(', ') || 'Pendiente'}</p>)}
      <p>Revisión del escenario: {comparison.revision}</p>
    </details>
  </section>;
}
