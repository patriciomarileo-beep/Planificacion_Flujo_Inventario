'use client';

import type { InventoryBudget, SalesSource } from '@/lib/inventory-budget';
import styles from './flujo-inventario.module.css';

interface Props {
  year: number;
  marginSource: SalesSource;
  budget: InventoryBudget | null;
  loading: boolean;
  error: string | null;
  onMarginSourceChange: (source: SalesSource) => void;
  onRetry: () => void;
}

export function SalesBasePanel({ year, marginSource, budget, loading, error, onMarginSourceChange, onRetry }: Props) {
  const available = budget !== null && budget.availability !== 'missing';
  return <section className={styles.salesBasePanel} aria-labelledby="sales-base-title">
    <div className={styles.salesBaseHeading}>
      <div><strong id="sales-base-title">Referencia de ventas {year}: PPTO (provisorio)</strong>
        <p>El PPTO es la referencia del año siguiente. La Hoja Mensual utiliza las ventas del ANO_2 seleccionado en Toolbox para los doce meses del año planificado, sin crecimiento adicional. Las ventas editadas manualmente tienen prioridad.</p>
      </div>
      <label>Base de margen {year}
        <select value={marginSource} aria-label={`Base de margen ${year}`} onChange={(event) => onMarginSourceChange(event.target.value as SalesSource)}>
          <option value="history">Margen histórico estimado</option>
          <option value="toolbox" disabled={!available}>Margen comercial PPTO (provisorio)</option>
        </select>
      </label>
    </div>
    {loading && <p role="status">Consultando PPTO (provisorio)… Los meses pendientes de carga no se sustituyen por históricos.</p>}
    {error && <div className={styles.warning} role="alert">{error} Las ventas sin edición manual quedan pendientes.
      <button type="button" className={styles.targetButton} onClick={onRetry}>Reintentar lectura PPTO</button>
    </div>}
    {!loading && !error && !available && <p className={styles.targetNotice}>Sin PPTO utilizable para {year}. Las ventas quedan pendientes hasta cargar el presupuesto o ingresar un supuesto mensual.</p>}
    {budget && <>
      <p className={styles.planFootnote}>Ejecución: {budget.executionDate ?? 'No disponible'} · Todos los negocios{budget.businesses.length > 0 && `: ${budget.businesses.join(', ')}`}.
        {' '}Referencia provisional; no equivale a OP. Cambiar la base de margen conserva las ventas editadas, ingresos, ajustes y stock inicial.</p>
      {budget.allZero && <p className={styles.targetNotice} role="status">El PPTO contiene ventas cero en los doce meses para esta selección. Se conservan esos valores; verifica la planificación comercial cargada.</p>}
      {budget.availability === 'partial' && <p className={styles.targetNotice}>PPTO parcial: los meses ausentes, nulos o inválidos quedan pendientes. Puedes completarlos mediante ventas manuales.</p>}
      <details className={styles.budgetWarnings}><summary>Procedencia y advertencias del PPTO</summary><ul>{budget.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul></details>
    </>}
  </section>;
}
