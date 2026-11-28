import type { InventoryMonth } from './demo-data';
import { summarizePeriod } from './demo-data';
import styles from './flujo-inventario-gtc.module.css';

interface SummaryKpisProps {
  rows: InventoryMonth[];
}

export function SummaryKpis({ rows }: SummaryKpisProps) {
  const summary = summarizePeriod(rows);
  if (!summary) return null;

  const cards = [
    { label: 'Stock inicial', value: summary.opening, detail: 'Valor del inventario al comenzar el período' },
    { label: 'Ingresos', value: summary.receipts, detail: 'Mercadería recibida, valorizada a costo' },
    { label: 'Salidas a costo', value: summary.cost, detail: 'Costo de la mercadería que salió' },
    { label: 'Stock final', value: summary.closing, detail: 'Valor del inventario al cierre del período' },
  ];
  const format = (value: number) => new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }).format(value);

  return (
    <div className={styles.kpiGrid}>
      {cards.map((card) => <div className={styles.kpi} key={card.label}>
        <span className={styles.kpiLabel}>{card.label}</span>
        <strong>{format(card.value)} <small>MM CLP</small></strong>
        <span className={styles.kpiDetail}>{card.detail}</span>
      </div>)}
    </div>
  );
}
