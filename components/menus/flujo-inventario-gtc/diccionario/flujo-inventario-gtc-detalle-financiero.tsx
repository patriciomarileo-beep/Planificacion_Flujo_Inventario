import styles from '../compartido/flujo-inventario-gtc.module.css';

const concepts = [
  ['Stock inicial', 'Valor del inventario disponible al abrir el período.'],
  ['Ingresos de inventario', 'Mercadería recibida y valorizada a costo. No equivale automáticamente a compras planificadas.'],
  ['Ajustes', 'Correcciones o traspasos que modifican el stock; requieren una causa identificable.'],
  ['Salidas a costo', 'Costo de la mercadería que dejó el inventario.'],
  ['Stock final', 'Saldo de inventario después de ingresos, ajustes y salidas.'],
  ['Venta neta', 'Importe obtenido por las ventas; no es el costo de la mercadería vendida.'],
  ['Margen', 'Parte de la venta neta que queda después de descontar el costo de venta.'],
  ['OTB', 'Planificación de compras. Solo se convierte en ingreso de inventario cuando la mercadería se recibe.'],
] as const;

export function DetalleFinancieroFlujoInventario() {
  return <div className={styles.panelStack}>
    <section className={styles.formulaBand} aria-labelledby="gtc-inventory-equation-title">
      <span className={styles.miniLabel}>Balance de inventario</span>
      <h3 id="gtc-inventory-equation-title">Stock final = Stock inicial + Ingresos + Ajustes − Salidas a costo</h3>
      <p>Ejemplo ficticio: 100 + 40 + 0 − 30 = 110 MM CLP.</p>
    </section>
    <section className={styles.band} aria-labelledby="gtc-financial-concepts-title">
      <div className={styles.sectionHeading}><div><h3 id="gtc-financial-concepts-title">Conceptos del flujo</h3><p>Definiciones introductorias para esta simulación, no reglas financieras oficiales.</p></div></div>
      <dl className={styles.conceptList}>{concepts.map(([term, description]) => <div key={term}><dt>{term}</dt><dd>{description}</dd></div>)}</dl>
    </section>
  </div>;
}
