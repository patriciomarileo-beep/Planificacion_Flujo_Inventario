import { LockKeyhole } from 'lucide-react';
import type { InventoryMonth } from './demo-data';
import { MONTHS } from './demo-data';
import { historicalComparison } from './planning-model';
import type { HistoricalIndicator } from './planning-model';
import styles from './inventory-flow.module.css';

interface Props {
  years: number[];
  months: number[];
  history: InventoryMonth[];
  indicator: HistoricalIndicator;
  label: string;
}

export function PlanningHistoryRows({ years, months, history, indicator, label }: Props) {
  return years.map((year) => <tr key={year} className={styles.planHistoryRow} data-history-indicator={indicator} data-history-year={year}>
    <th scope="row"><span><LockKeyhole size={11} aria-hidden="true" />{year} · Histórico</span><span className={styles.srOnly}> · {label}, solo lectura</span></th>
    {months.map((month) => {
      const result = historicalComparison(history, year, month, indicator);
      const unit = indicator === 'margin' ? '%' : 'MM CLP';
      const value = result.value === null ? result.comparable ? 'Sin dato' : 'No comparable'
        : `${new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }).format(result.value)}${indicator === 'margin' ? '%' : ''}`;
      const description = `${label}: ${MONTHS[month - 1]} ${year}, ${unit}. ${result.reason}`;
      return <td key={month} title={description} aria-label={`${value}. ${description}`}>{value}</td>;
    })}
  </tr>);
}
