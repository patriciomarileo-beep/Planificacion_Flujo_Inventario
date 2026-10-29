import { LockKeyhole } from 'lucide-react';
import type { InventoryBudget } from '@/lib/inventory-budget';
import { MONTHS } from './demo-data';
import styles from './inventory-flow.module.css';

export function ToolboxReferenceRow({ budget, months, kind = 'sales' }: { budget: InventoryBudget | null; months: number[]; kind?: 'sales' | 'margin' }) {
  const isMargin = kind === 'margin';
  return <tr className={styles.planHistoryRow} data-toolbox-reference={isMargin ? undefined : '2027_E'} data-toolbox-margin-reference={isMargin ? '2027_E' : undefined}>
    <th scope="row"><span><LockKeyhole size={11} aria-hidden="true" />{isMargin ? 'Margen comercial 2027_E — Toolbox' : '2027_E · Toolbox'}</span><span className={styles.srOnly}> · {isMargin ? 'Margen comercial provisional, no margen contable' : 'Venta neta estimada original'}, solo lectura, no OP</span></th>
    {months.map((month) => {
      const row = budget?.rows.find((item) => item.month === month);
      const amount = isMargin ? row?.commercialMarginPercent : row?.sales;
      const usable = row && (isMargin ? row.marginStatus === 'available' : row.status === 'available' || row.status === 'zero') && amount !== null && amount !== undefined;
      const value = usable ? new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }).format(amount!) + (isMargin ? '%' : '') : isMargin ? 'No calculable' : 'Sin dato';
      const help = `${MONTHS[month - 1]} 2027; ejecución ${budget?.executionDate ?? 'no disponible'}. `
        + (isMargin ? `${row?.marginReason ?? 'Sin margen comercial disponible.'} Referencia original sin editar; pendiente de validación de Hugo.` : usable ? `${row.records} registros; ${row.zeroRecords} con venta cero. Importe original sin editar, en MM CLP según convención de la fuente. No equivale a OP.`
          : 'Referencia ausente, nula o inválida; no se reemplaza por cero.')
        + (amount === null || amount === undefined ? '' : ` Valor sin redondear: ${new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 }).format(amount)} ${isMargin ? '%' : 'MM CLP'}.`);
      return <td key={month} title={help} aria-label={`${value}. ${help}`}>{value}</td>;
    })}
  </tr>;
}
