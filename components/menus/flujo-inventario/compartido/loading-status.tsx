import styles from './flujo-inventario.module.css';

export function LoadingStatus({ title, detail, completed, total, compact = false }: {
  title: string; detail?: string; completed?: number; total?: number; compact?: boolean;
}) {
  const measured = typeof completed === 'number' && typeof total === 'number' && total > 0;
  const value = measured ? Math.min(total, Math.max(0, completed)) : 0;
  return <div className={`${styles.loadingCard} ${compact ? styles.loadingCompact : ''}`} role="status" aria-live="polite">
    <div className={styles.loadingHeader}>
      <span className={styles.loadingSpinner} aria-hidden="true" />
      <div className={styles.loadingCopy}><strong>{title}</strong>{detail && <span>{detail}</span>}</div>
      {measured && <span className={styles.loadingCount}>{value} / {total}</span>}
    </div>
    {measured ? <div className={styles.loadingTrack} role="progressbar" aria-label="Marcas procesadas" aria-valuemin={0} aria-valuemax={total} aria-valuenow={value}>
      <span style={{ width: `${value / total * 100}%` }} />
    </div> : <div className={styles.loadingTrack} aria-hidden="true"><span className={styles.loadingIndeterminate} /></div>}
    {!compact && <div className={styles.loadingSkeleton} aria-hidden="true"><span /><span /><span /></div>}
  </div>;
}
