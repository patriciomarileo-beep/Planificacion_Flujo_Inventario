import { INVENTORY_ADJUSTMENT_FORMULA } from '../compartido/projection-model';
import { PLANNING_FINANCIAL_DAYS_FORMULA } from '../compartido/planning-financial-days';
import { PLANNING_COVERAGE_DAYS_FORMULA } from '../compartido/planning-coverage-days';
import { PLANNING_GMROI_FORMULA } from '../compartido/planning-gmroi';
import styles from '../compartido/flujo-inventario.module.css';

interface SheetConcept {
  id: string; name: string; unit: string; definition: string; formula: string;
  interpretation: string; example: string; totals: string; source: string;
}

const groups: Array<{ id: string; title: string; description: string; concepts: SheetConcept[] }> = [
  {
    id: 'comercial', title: 'Venta y rentabilidad',
    description: 'Ingresos por venta, crecimiento y contribución del margen.',
    concepts: [
      {
        id: 'venta', name: 'Venta neta proyectada', unit: 'MM CLP',
        definition: 'Importe de venta neta previsto para cada mes, dentro de la marca, clase y año seleccionados. Es la base comercial con la que se proyectan el costo y la rentabilidad del inventario.',
        formula: 'Venta mensual = suma de la venta de los negocios incluidos',
        interpretation: 'Permite evaluar el volumen de venta del plan. Al editar una venta, se conserva el margen estimado aplicable y se recalcula su salida a costo; ese cambio se transmite al stock y a los indicadores posteriores.',
        example: 'Dos negocios con ventas de 700 y 500 MM CLP generan una venta mensual de 1.200 MM CLP.',
        totals: 'H1, H2 y año suman las ventas mensuales de cada período. Si faltan importes necesarios, el total permanece incompleto.',
        source: 'Toolbox, plan anual guardado o edición del usuario. En el año en curso se combinan los datos REAL y FR según el corte y su disponibilidad; los años futuros usan el escenario año_E.',
      },
      {
        id: 'variacion', name: 'Variación vs. referencia', unit: '%',
        definition: 'Cambio relativo de la venta neta proyectada frente a la venta del mismo mes del año anterior. Compara períodos equivalentes para mantener la estacionalidad.',
        formula: '((Venta neta proyectada / venta del mismo mes del año anterior) − 1) × 100',
        interpretation: 'Un porcentaje positivo indica crecimiento; uno negativo, contracción. Editar esta variación modifica el monto de venta del plan. Cuando la referencia es cero o falta, se debe ingresar la venta por monto.',
        example: 'Una venta de 1.200 frente a 1.000 MM CLP del año anterior representa un crecimiento de 20%.',
        totals: 'Se recalcula con las ventas acumuladas del período comparado. Los porcentajes mensuales no se suman ni se promedian.',
        source: 'Venta visible en Hoja Mensual y referencia del mismo mes del año anterior. Si faltan datos de venta o referencia, o la referencia es cero, la variación mensual, semestral y anual se considera 0 por criterio de la hoja.',
      },
      {
        id: 'margen-estimado', name: 'Margen estimado (%)', unit: '%',
        definition: 'Proporción de la venta que queda después de descontar las salidas a costo del plan. Vincula la hipótesis comercial de venta con el consumo de inventario.',
        formula: '((Venta neta proyectada − Salidas a costo) / Venta neta proyectada) × 100',
        interpretation: 'Un mayor margen implica menor costo por cada peso vendido, manteniendo constante la venta. Editar el margen recalcula el costo; editar el costo directamente recalcula el margen. La venta cero impide calcular esta razón.',
        example: 'Venta de 1.200 y costo de 600 MM CLP: margen estimado de 50,0%.',
        totals: 'Se usa (venta total − costo total) / venta total × 100. El resultado pondera el peso de cada negocio y mes; no es el promedio simple de sus porcentajes.',
        source: 'Ventas y costos del escenario mensual de Toolbox, plan guardado o hipótesis manual. Sin registros REAL se busca FR; si no es utilizable, se aplica la condición de Venta neta proyectada, incluido año_E para años futuros.',
      },
      {
        id: 'margen-contable', name: 'Margen Contable (%)', unit: '%',
        definition: 'Relación entre el importe de margen contable informado por Toolbox y la venta neta proyectada que se muestra en la hoja. Conserva la definición contable del origen para medir su contribución sobre el plan de venta.',
        formula: '(Margen contable del mes / Venta neta proyectada del mes) × 100',
        interpretation: 'Puede diferir del Margen estimado porque utiliza el importe contable de origen. Al editar la venta cambia el denominador y se recalcula el porcentaje; el importe contable de origen se mantiene. Alimenta el cálculo de GMROI.',
        example: 'Margen contable de 540 y venta proyectada de 1.200 MM CLP: 45,0%.',
        totals: 'Se divide la suma del margen contable por la suma de la venta de los mismos meses con ambos importes disponibles. Puede representar un período parcial; el detalle de la celda identifica los meses incluidos.',
        source: 'Importe MARGEN_CONTABILIDAD de Toolbox. Por mes: REAL de añoE; si falta, añoFR; si también falta, año_E. FR y _E se consultan sin condición de origen REAL. Un cero válido se conserva. La fila se muestra cuando existe algún porcentaje mensual positivo.',
      },
    ],
  },
  {
    id: 'inventario', title: 'Balance y movimientos de inventario',
    description: 'Apertura, recepciones, conciliación, consumo y saldo de cierre, valorizados a costo.',
    concepts: [
      {
        id: 'stock-inicial', name: 'Stock inicial', unit: 'MM CLP',
        definition: 'Valor del inventario al inicio del mes. Representa el capital de inventario con el que comienza el período antes de incorporar sus movimientos.',
        formula: 'Stock inicial del mes = Stock final del mes anterior, en la proyección',
        interpretation: 'La continuidad entre cierres y aperturas permite seguir el efecto de cada decisión. Un cambio en el cierre de un mes se arrastra a las aperturas siguientes de la simulación.',
        example: 'Si junio cierra con 1.000 MM CLP, julio comienza con 1.000 MM CLP.',
        totals: 'H1 y año toman la apertura de enero; H2 toma la de julio. Los saldos iniciales mensuales no se suman.',
        source: 'Apertura histórica utilizable o del plan guardado; en meses simulados, cierre previo.',
      },
      {
        id: 'ingresos', name: 'Ingresos previstos', unit: 'MM CLP',
        definition: 'Recepciones de mercadería valorizadas a costo que se incorporan al inventario durante el mes. Permiten planificar la disponibilidad necesaria para sostener las ventas.',
        formula: 'Ingreso mensual = suma de las recepciones o compras de respaldo aplicables al mes',
        interpretation: 'Aumentan el stock disponible. Su efecto depende del mes de llegada; una compra aprobada o un pago al proveedor pueden ocurrir en otro período. Las ediciones manuales del mes tienen prioridad.',
        example: 'Una recepción de 200 MM CLP incorpora ese importe al balance de inventario del mes.',
        totals: 'Se suman los ingresos de los meses del semestre o año.',
        source: 'Para 2026 y 2027, CTO_ACUM_INGRESO; si una clase no tiene datos utilizables, COMPRA de ingresos y compras, por marca, clase, año y mes. TODAS suma después de resolver ese respaldo por clase. Sin ambas fuentes se usa 0; desde 2028 se mantiene el patrón histórico de ingresos.',
      },
      {
        id: 'ajustes', name: 'Ajustes previstos', unit: 'MM CLP',
        definition: 'Diferencia de conciliación necesaria para explicar el cierre frente a la apertura, los ingresos y las salidas a costo. El portal la calcula como un residual del balance.',
        formula: INVENTORY_ADJUSTMENT_FORMULA,
        interpretation: 'Un ajuste positivo incrementa el inventario y uno negativo lo reduce. El residual requiere revisar las fuentes para atribuirlo a una causa, como una regularización o un traspaso. En meses simulados se parte de un ajuste base cero y pueden aparecer pequeñas diferencias por redondeo del cierre.',
        example: 'Cierre 950 − apertura 1.000 − ingresos 200 + costo 300 = ajuste positivo de 50 MM CLP.',
        totals: 'Se suman los ajustes mensuales del período. Un importe pequeño puede mostrarse como 0 por la precisión visual elegida.',
        source: 'Importes de cierre, apertura, ingresos y salidas a costo que utiliza la Hoja Mensual.',
      },
      {
        id: 'salidas', name: 'Salidas a costo', unit: 'MM CLP',
        definition: 'Valor a costo de la mercadería que sale del inventario en el mes. Es el consumo que se descuenta del balance para sostener la venta del plan.',
        formula: 'Con hipótesis manual de venta o margen: Venta neta proyectada × (1 − Margen estimado % / 100)',
        interpretation: 'A mayor costo, manteniendo los demás movimientos, disminuye el stock final. También cambia el ritmo de consumo utilizado en Días Financieros y Días Cobertura. Una edición directa del costo tiene prioridad hasta una nueva edición de venta o margen.',
        example: 'Venta de 1.200 MM CLP con margen estimado de 50%: salidas a costo de 600 MM CLP.',
        totals: 'Se suman los costos de los negocios y meses incluidos. Los porcentajes de margen se recalculan a partir de esos importes.',
        source: 'Base Toolbox: −SUM(VENTA_COSTO), para llevar el signo de origen al consumo del balance. Sin REAL se aplica el escenario mensual de ventas. También puede provenir del plan guardado o de una edición manual.',
      },
      {
        id: 'stock-final', name: 'Stock final proyectado', unit: 'MM CLP',
        definition: 'Saldo de inventario que se espera mantener al terminar el mes después de aplicar todas las entradas y salidas. Es la base de los indicadores de días y de la inversión media utilizada en GMROI.',
        formula: 'Stock inicial + Ingresos previstos + Ajustes previstos − Salidas a costo',
        interpretation: 'Un saldo elevado concentra capital en inventario. Un saldo negativo proyectado indica que el consumo supera la disponibilidad del escenario y exige revisar ventas, recepciones o saldos de apertura.',
        example: '1.000 de apertura + 200 de ingresos + 50 de ajustes − 300 de costo = 950 MM CLP al cierre.',
        totals: 'H1 toma el cierre de junio; H2 y año, el de diciembre. Los stocks de cierre mensuales no se suman.',
        source: 'Cierre histórico utilizable o plan guardado; en la simulación se obtiene de la ecuación de inventario y se arrastra al mes siguiente.',
      },
    ],
  },
  {
    id: 'indicadores', title: 'Eficiencia y retorno del inventario',
    description: 'Los días usan períodos de consumo diferentes. GMROI relaciona el margen anualizado con el stock promedio.',
    concepts: [
      {
        id: 'dias-financieros', name: 'Días Financieros', unit: 'Días',
        definition: 'Expresa cuántos días de consumo representa el inventario de cierre frente al costo diario promedio acumulado desde enero hasta el mes analizado.',
        formula: PLANNING_FINANCIAL_DAYS_FORMULA,
        interpretation: 'Relaciona el capital de inventario de cierre con el ritmo de salidas acumulado del año. En los meses habilitados puedes editar los días: Ingresos previstos = días objetivo × costo diario acumulado − stock inicial − ajustes + salidas a costo. La edición actualiza el cierre y los saldos posteriores; si exige ingresos negativos se informa el mínimo de días alcanzable con ingresos cero. Este indicador se concentra en inventario; el ciclo de caja completo también requiere los plazos de cobro y pago.',
        example: 'En junio: stock 600 MM CLP y costo enero–junio 1.800 MM CLP. Costo diario = 1.800 / 180 = 10; Días Financieros = 600 / 10 = 60 días. Con apertura 700, costo del mes 300 y ajustes cero, editar el objetivo a 80 días recalcula los ingresos a 400 MM CLP y el cierre a 800 MM CLP.',
        totals: 'H1 es el promedio aritmético de enero a junio (suma de los 6 meses / 6); H2, de julio a diciembre (suma de los 6 meses / 6); Total anual, de enero a diciembre (suma de los 12 meses / 12). Se usan los valores mensuales sin redondeo previo, también en las referencias de otros años.',
        source: 'Stock de cierre y salidas a costo de Hoja Mensual. Usa 30 días por mes. Si faltan datos de stock o costos, o el costo diario es cero, el indicador mensual se considera 0 por criterio de la hoja y ese cero se incluye en los promedios semestrales y anual. Los meses pendientes por duplicados o no calculables impiden calcular el promedio del período.',
      },
      {
        id: 'dias-cobertura', name: 'Días Cobertura', unit: 'Días',
        definition: 'Mide cuántos días de consumo futuro puede representar el stock al cierre, usando las salidas a costo previstas para los doce meses siguientes.',
        formula: PLANNING_COVERAGE_DAYS_FORMULA,
        interpretation: 'Aporta una lectura hacia adelante del abastecimiento. La ventana excluye el mes analizado y puede cruzar al año siguiente; por eso puede quedar pendiente aunque el año seleccionado tenga sus doce meses completos.',
        example: 'Al cierre de junio: stock 600 MM CLP y costo de julio a junio siguiente de 3.600 MM CLP. Costo diario = 3.600 / 360 = 10; cobertura = 60 días.',
        totals: 'H1 toma la cobertura calculada al cierre de junio; H2 y año, la de diciembre, cada una con sus propios doce meses futuros.',
        source: 'Stock final y costos futuros de Hoja Mensual. Si faltan costos futuros se muestra 0 solo como presentación: el indicador sigue pendiente. Una base de consumo cero se presenta como —, con la causa en el detalle de la celda.',
      },
      {
        id: 'gmroi', name: 'GMROI', unit: 'Veces',
        definition: 'Retorno del margen sobre la inversión en inventario. En este portal relaciona el margen contable anualizado acumulado hasta el mes con el inventario de cierre promedio de esos mismos meses. Permite evaluar la contribución del margen por cada peso promedio mantenido en inventario.',
        formula: PLANNING_GMROI_FORMULA,
        interpretation: 'Un GMROI de 1,2 indica 1,2 pesos de margen contable anualizado por cada peso de stock promedio, según esta metodología. Debe leerse junto con el margen y el nivel de inventario; el indicador no incorpora por sí mismo la caja ni la rentabilidad neta del negocio.',
        example: 'En febrero: enero vende 100 al 20% y cierra en 500; febrero vende 200 al 30% y cierra en 700. Margen acumulado = 80; anualizado = (80 / 2) × 12 = 480; stock promedio = 600. GMROI = 0,8 veces.',
        totals: 'H1 muestra el GMROI acumulado a junio; H2 y año, el acumulado a diciembre. H2 mantiene la acumulación desde enero. Los ratios mensuales no se suman ni se promedian.',
        source: 'Importe de margen contable y stock final de cada mes del año seleccionado. Se acumula el importe contable directamente, conservando los ajustes de meses con venta cero. Se requiere la secuencia completa enero–mes, ventas conocidas y un stock promedio distinto de cero. Se muestra con un decimal.',
      },
    ],
  },
];

const readingRules = [
  ['Unidades y precisión', 'MM CLP significa millones de pesos chilenos: 1 MM CLP = $1.000.000. Los importes respetan la opción de 0 o 2 decimales; los márgenes y GMROI muestran un decimal y los días se muestran enteros. Los cálculos conservan la precisión interna.'],
  ['Semestres y año', 'H1 corresponde a enero–junio y H2 a julio–diciembre. Los movimientos se suman; las aperturas y cierres toman el saldo del extremo del período; los porcentajes se recalculan con sus importes y los indicadores de días y GMROI toman el cierre de junio o diciembre.'],
  ['REAL, FR y PPTO', 'REAL identifica registros de origen real. FR es el escenario de forecast, por ejemplo 2027FR. El escenario año_E, por ejemplo 2027_E, es la referencia estimada utilizada para PPTO. La existencia de un valor de respaldo debe revisarse junto con su procedencia; un cero válido conserva su valor.'],
  ['Marca, clase y TODAS', 'Los conceptos aplican al alcance seleccionado. TODAS consolida las clases de la marca; los importes se agregan y los ratios se calculan con los importes consolidados. Cada usuario consulta las marcas que tiene autorizadas.'],
  ['Valores sin datos', 'Para todas las marcas, clases y años, las celdas sin importe o sin resultado calculable de Hoja mensual muestran 0 con el formato de su unidad. El criterio incluye meses, referencias históricas, PPTO, desgloses y totales semestrales y anuales. El detalle de cada celda conserva el origen y explica cuándo el cero corresponde a información ausente. Las ediciones manuales inválidas conservan su validación.'],
  ['Ediciones y procedencia', 'Los meses históricos de solo lectura conservan sus saldos. En meses editables, cambiar venta, margen, costo o ingresos puede afectar los cierres siguientes. Al pasar el cursor o consultar el detalle de una celda se puede revisar su fórmula y origen; Guardar plan anual persiste los cambios.'],
] as const;

export function DiccionarioFlujoInventario() {
  return <div className={styles.dictionary}>
    <header className={styles.dictionaryIntro}>
      <span className={styles.miniLabel}>Guía financiera del portal</span>
      <h3>Diccionario de Hoja Mensual</h3>
      <p>Significado, cálculo e interpretación de los 12 conceptos utilizados en Planificación. Los ejemplos son ilustrativos y sus importes están expresados en MM CLP.</p>
      <nav className={styles.dictionaryNav} aria-label="Secciones del diccionario">
        {groups.map(group => <a key={group.id} href={`#diccionario-${group.id}`}>{group.title}</a>)}
        <a href="#diccionario-lectura">Criterios de lectura</a>
      </nav>
    </header>

    <aside className={styles.dictionaryBalance} aria-labelledby="dictionary-balance-title">
      <h4 id="dictionary-balance-title">La ecuación que conecta la hoja</h4>
      <p>Stock final = Stock inicial + Ingresos previstos + Ajustes previstos − Salidas a costo</p>
      <span>La venta y el margen determinan el costo del escenario; los movimientos explican el stock y sus indicadores.</span>
    </aside>

    {groups.map(group => <section key={group.id} id={`diccionario-${group.id}`} className={styles.dictionarySection} aria-labelledby={`dictionary-heading-${group.id}`}>
      <div className={styles.dictionarySectionHeading}><h4 id={`dictionary-heading-${group.id}`}>{group.title}</h4><p>{group.description}</p></div>
      <div className={styles.dictionaryGrid}>
        {group.concepts.map(concept => <article key={concept.id} id={`concepto-${concept.id}`} className={styles.dictionaryConcept}>
          <header><h5>{concept.name}</h5><span>{concept.unit}</span></header>
          <p>{concept.definition}</p>
          <div className={styles.dictionaryFormula}><span>Cálculo en el portal</span><p>{concept.formula}</p></div>
          <dl className={styles.dictionaryDescription}><div><dt>Lectura financiera</dt><dd>{concept.interpretation}</dd></div></dl>
          <details className={styles.dictionaryDetails}>
            <summary>Ejemplo, totales y origen</summary>
            <dl className={styles.dictionaryDescription}>
              <div><dt>Ejemplo ilustrativo</dt><dd>{concept.example}</dd></div>
              <div><dt>Totales H1, H2 y año</dt><dd>{concept.totals}</dd></div>
              <div><dt>Origen y condiciones</dt><dd>{concept.source}</dd></div>
            </dl>
          </details>
        </article>)}
      </div>
    </section>)}

    <section id="diccionario-lectura" className={styles.dictionaryReading} aria-labelledby="dictionary-reading-title">
      <h4 id="dictionary-reading-title">Criterios de lectura de Hoja Mensual</h4>
      <dl className={styles.dictionaryDescription}>{readingRules.map(([term, description]) => <div key={term}><dt>{term}</dt><dd>{description}</dd></div>)}</dl>
    </section>
  </div>;
}
