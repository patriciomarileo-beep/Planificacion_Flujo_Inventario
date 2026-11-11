import type { ProjectionContext } from './projection-model';
import type { CalendarScenarioMonth } from './scenario-year';
import { MONTHS } from './demo-data';
import styles from './inventory-flow.module.css';

interface ScenarioMonthTableProps {
  rows: CalendarScenarioMonth[];
  context: ProjectionContext;
  receipts: Record<string, string>;
  adjustments: Record<string, string>;
  onReceiptChange: (key: string, value: string) => void;
  onAdjustmentChange: (key: string, value: string) => void;
}

const format = (value: number | null) => value === null ? 'Pendiente'
  : new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }).format(value);

export function ScenarioMonthTable({ rows, context, receipts, adjustments, onReceiptChange, onAdjustmentChange }: ScenarioMonthTableProps) {
  return <div className={styles.tableScroll}>
    <table className={`${styles.table} ${styles.scenarioTable}`}>
      <thead><tr><th>Mes</th><th>Stock inicial</th><th>Venta estimada</th><th>Ingresos previstos</th><th>Ajustes</th><th>Salidas a costo</th><th>Stock final</th></tr></thead>
      <tbody>{rows.map((row) => {
        const key = `${row.year}-${row.month}`;
        const reference = context.receiptReferences[row.month];
        const suggestedReceipt = reference && reference.year <= row.year ? String(reference.value) : '';
        return <tr key={key}>
          <th scope="row">{MONTHS[row.month - 1]} {row.year}<small className={styles.scenarioSource}>{row.sourceLabel ?? (row.phase === 'bridge' ? 'Puente simulado' : 'Simulación')}</small></th>
          <td>{format(row.opening)}</td>
          <td>{format(row.sales)}<small className={styles.scenarioSource}>{row.salesOrigin}</small></td>
          <td>{row.readOnly ? format(row.receipts) : <input className={styles.scenarioInput} type="number" min="0" step="any" inputMode="decimal"
            aria-label={`Ingresos previstos ${MONTHS[row.month - 1]} ${row.year} en MM CLP`}
            value={receipts[key] ?? suggestedReceipt} placeholder="Ingresar"
            onChange={(event) => onReceiptChange(key, event.target.value)} />}
            <small className={styles.scenarioSource}>{row.receiptsOrigin}</small></td>
          <td>{row.readOnly ? format(row.adjustments) : <input className={styles.scenarioInput} type="number" step="any" inputMode="decimal"
            aria-label={`Ajustes previstos ${MONTHS[row.month - 1]} ${row.year} en MM CLP`}
            value={adjustments[key] ?? '0'} onChange={(event) => onAdjustmentChange(key, event.target.value)} />}
            <small className={styles.scenarioSource}>{row.sourceLabel ?? (adjustments[key] === undefined ? 'Hipótesis 0' : 'Supuesto manual')}</small></td>
          <td>{format(row.cost)}</td>
          <td className={styles.finalCell}>{format(row.closing)}{row.missing.length > 0 && <small className={styles.scenarioMissing}>{row.missing.join(', ')}</small>}</td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}
