import type { InventoryMonth } from '../compartido/demo-data';
import type { ConsolidationInfo } from '@/lib/menus/flujo-inventario/compartido/inventory-history-filter';
import { FlowChart } from '../compartido/flow-chart';
import { InventoryTable } from '../compartido/inventory-table';
import { SummaryKpis } from '../compartido/summary-kpis';
import styles from '../compartido/flujo-inventario-gtc.module.css';

interface HistoryPanelProps {
  rows: InventoryMonth[];
  warnings?: string[];
  complete?: boolean;
  consolidation?: ConsolidationInfo | null;
}

export function HistoricoFlujoInventario({ rows, consolidation }: HistoryPanelProps) {
  const chartRows = rows.filter((row) => row.quality === 'observed');
  return <div className={styles.panelStack}>
    {consolidation && <div className={styles.warning} role={'status'}>
      <strong>{consolidation.partialMonths > 0 ? 'Consolidado parcial' : 'Consolidado analitico no certificado'}: {consolidation.contributingBrands.length} marcas y {consolidation.contributingClasses.length} clases con senales de inventario.</strong>
      <p>{consolidation.brands.length} marcas y {consolidation.classes.length} clases tienen filas; {consolidation.partialMonths} meses presentan combinaciones sin senales, ausencias o posibles duplicaciones. Los KPI son orientativos.</p>
      {consolidation.allClasses && <p>Clases consideradas: {consolidation.classes.join(', ')}. Su comparabilidad financiera requiere validacion de negocio.</p>}
      {consolidation.classesWithoutStock.length > 0 && <p>Sin saldos de stock observados: {consolidation.classesWithoutStock.join(', ')}.</p>}
      {consolidation.allBrands && consolidation.allClasses && <p>Este consolidado refleja categorias disponibles en la tabla, no necesariamente todo el inventario financiero oficial de FORUS.</p>}
      <details><summary>Ver marcas consideradas</summary><p>{consolidation.brands.join(', ')}</p></details>
    </div>}
    <SummaryKpis rows={rows} />
    <section className={styles.band} aria-labelledby="gtc-history-stock-title">
      <div className={styles.sectionHeading}><div><h3 id="gtc-history-stock-title">Evolución mensual del stock final</h3><p>Inventario valorizado en MM CLP</p></div><span>BigQuery</span></div>
      <FlowChart rows={chartRows} kind="stock" interactive />
    </section>
    <section className={styles.band} aria-labelledby="gtc-history-movement-title">
      <div className={styles.sectionHeading}><div><h3 id="gtc-history-movement-title">Ingresos y salidas</h3><p>Movimientos mensuales a costo, MM CLP</p></div></div>
      <FlowChart rows={chartRows} kind="movements" interactive />
    </section>
    <section className={styles.band} aria-labelledby="gtc-history-table-title">
      <div className={styles.sectionHeading}><div><h3 id="gtc-history-table-title">Detalle mensual</h3><p>Importes en MM CLP. Stock inicial y final son saldos, no movimientos acumulables.</p></div></div>
      <InventoryTable rows={rows} />
    </section>
  </div>;
}
