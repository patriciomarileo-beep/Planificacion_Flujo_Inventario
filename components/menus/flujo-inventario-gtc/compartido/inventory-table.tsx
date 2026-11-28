import type { InventoryMonth } from './demo-data';
import { MONTHS } from './demo-data';
import styles from './flujo-inventario-gtc.module.css';

const format = (value: number) => new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }).format(value);

interface InventoryTableProps {
  rows: InventoryMonth[];
}

export function InventoryTable({ rows }: InventoryTableProps) {
  return (
    <div className={styles.tableScroll}>
      <table className={styles.table}>
        <thead><tr><th>Mes</th><th>Stock inicial</th><th>Ingresos</th><th>Ajustes</th><th>Salidas a costo</th><th>Stock final</th></tr></thead>
        <tbody>{rows.map((row) => (
          <tr key={`${row.year}-${row.month}`}>
            <th scope="row">{MONTHS[row.month - 1]} {row.year}{row.quality === 'unverified' ? ' (sin validar)' : ''}</th>
            <td>{format(row.opening)}</td><td>{format(row.receipts)}</td><td>{format(row.adjustments)}</td><td>{format(row.cost)}</td><td className={styles.finalCell}>{format(row.closing)}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}
