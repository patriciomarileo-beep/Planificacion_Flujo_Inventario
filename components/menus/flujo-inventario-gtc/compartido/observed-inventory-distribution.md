# H4.2 — Distribución observada de inventario 2026 (experimental, sin interfaz)

## Alcance y decisiones

Función pura por Marca/Clase/Año, sin exigir Colección, Género o Tipo en la navegación. Los grupos son el universo conjunto Género/Tipo. No importa ni ejecuta el motor detallado 2026, el motor de salidas proyectadas H4.1, motores 2027, React, lectores, SQL o persistencia. No está conectada a la hoja. El adaptador consume el contrato existente `SegmentReconstructionData`, exclusivamente en memoria.

La salida válida requiere inventario mensual no negativo en TODOS los grupos, costos observados intactos y conservación exacta de las aperturas, ingresos y ajustes del conjunto. Una solución numérica no certifica inventario físico ni aprueba la metodología financiera.

## Contratos y funciones

- `buildInventoryComposition`: composición completa a partir de ventanas históricas verificadas. Numerador = costo neto del grupo en la ventana; denominador = costo neto del conjunto compatible. Los retornos comerciales se conservan al agregar. Un numerador neto negativo no se trunca: invalida esa composición.
- `reconstructObservedInventory`: atribuye apertura e ingresos positivos mediante optimización con límites explícitos. Los ajustes y las recepciones negativas se atribuyen mediante la composición histórica y quedan fijos. Las salidas observadas, incluidas devoluciones negativas, no se optimizan.
- `inventoryGenderRows`: suma de los Tipos del mismo Género solamente cuando el resultado conjunto es factible o está explícitamente sin conciliar. Conserva el estado superior; no genera una aprobación financiera.
- `prepareObservedInventoryStudy`: preparación de un estudio a partir de los lectores existentes; no realiza consultas. Requiere un manifiesto explícito de Colecciones financieras disjuntas y una justificación de alcance y redondeo. Verifica unicidad y presencia del mismo conjunto mensual, sin sumar períodos ni subtotales. Conserva un contraste por Colección contra `TB_INVENTARIO_HISTORICO`: coincide, difiere o no disponible. Una contradicción conocida impide clasificar un resultado como conciliado.

El manifiesto de Colecciones es un insumo que debe validar el responsable de fuentes: la unicidad de una clave no demuestra por sí sola que los saldos sean disjuntos. No se debe incluir un subtotal junto con sus componentes.

## Método histórico

Se admiten una ventana completa de 2024 o 2025, o ambas con meses, alcance, valorización y versión compatibles. No se usan costos 2026 para atribuir enero. No se activa automáticamente una referencia por producto.

En `pooled-costs`:

~~~text
participación(g) = [costo(g, 2024) + costo(g, 2025)] / [costo(total, 2024) + costo(total, 2025)]
~~~

No es un promedio 50/50 de porcentajes. Cada año pesa según su denominador observado. El conjunto debe conservar el control total de cada ventana. La cobertura requiere evidencia explícita; no se infiere de un nulo. Un segmento ausente en ambos históricos queda sin participación válida. Si aparece en uno, participa en la composición conjunta de ambos sin agregar porcentajes independientes.

La combinación anual de todas las Colecciones cubre el ciclo comercial completo, pero su representatividad para inventario es un supuesto experimental que requiere revisión de negocio; el motor no la selecciona como metodología oficial.

## Optimización y límites

Para un bloque observado continuo se minimiza:

~~~text
sum_g |apertura_asignada(g) - apertura_histórica(g)|
+ sum_mes,g |ingreso_asignado(mes,g) - ingreso_histórico(mes,g)|
~~~

Sujeto a:

- Suma de aperturas = apertura financiera del conjunto.
- Suma de ingresos de cada mes = ingreso financiero mensual del conjunto.
- Límites mínimos y máximos explícitos por grupo y componente.
- Ajustes financieros mensuales atribuidos y salidas observadas fijos.
- Cierre(m,g) = apertura(m,g) + ingreso(m,g) + ajuste(m,g) - costo_observado(m,g) >= 0.
- Apertura(m+1,g) = cierre(m,g) dentro del mismo bloque.

Se utiliza una red temporal de flujo de costo mínimo, con arcos de asignación preferida y de desviación, y arcos de continuidad por grupo. No existen arcos de meses posteriores hacia anteriores, ni transferencias de stock entre productos. La modificación de una atribución estimada no constituye movimiento físico.

Las entradas requieren `redistributionReference` y límites completos: el motor no supone que cualquier reasignación sea una decisión de negocio aprobada. El estudio real usa, solo como diagnóstico, límites amplios 0..total dentro de Marca/Clase. Su factibilidad eventual no legitimaría automáticamente esos límites para producción.

Los ajustes no se utilizan como variable de equilibrio. Una base financiera nueva requiere `anchor` con referencia independiente; inicia un bloque separado y registra su diferencia, nunca como recepción ni ajuste. Sin ese anclaje explícito, una diferencia con la apertura publicada se informa y el motor conserva su continuidad reconstruida.

Los costos se identifican como `observed` o `certified-zero` con referencia; no hay corte fijo en septiembre. Un dato proyectado o sin procedencia observada se rechaza. La ausencia de una fila mensual no se convierte en cero.

## Precisión

Las cantidades del motor son decimales exactos en unidades enteras BigInt; la escala permitida es 0..9 decimales de la unidad declarada. No se utilizan porcentajes aproximados para calcular importes. La atribución preferida usa restos mayores con desempate ordinal por ID. La precisión excesiva se rechaza.

El adaptador existente recibe FLOAT64: por eso exige una conversión de frontera explícitamente justificada (`quantizationJustification`). Utiliza redondeo simétrico al quantum indicado y devuelve original, valor convertido y diferencia para CADA conversión. Los importes originales no se modifican. La conservación del motor es exacta sobre las cantidades convertidas; no se afirma igualdad binaria con los FLOAT64 ni se ocultan las diferencias de conversión.

El estudio emplea 0,000000001 MM$ (0,001 CLP) y conserva la trazabilidad de esa aproximación. La precisión final de una futura integración deberá acordarse y validarse, antes de presentar estos importes como saldos aprobados.

## Estados y conciliación

- `feasible`: todas las restricciones se satisfacen y los controles publicados coinciden.
- `unreconciled`: distribución no negativa, pero difiere del saldo publicado, su apertura o su ecuación fuente. No equivale a planificación financieramente aprobada.
- `infeasible`: falta inventario o los límites impiden atribuirlo. Se informa monto, grupo y mes cuando son identificables. No se entregan cierres ficticios para el bloque fallido.
- `incomplete-data`: faltan saldos, movimientos, costos, participación o cobertura. No se resuelve sustituyendo nulos por cero.
- `invalid-input`: versiones, alcances, períodos, precisión o controles incompatibles.

Los controles distinguen diferencia contra cierre publicado, costo comercial menos financiero, diferencia de la ecuación financiera fuente y discontinuidad de anclaje. No distribuyen esas diferencias como movimientos nuevos. Si falla un bloque posterior, cualquier fila de bloques anteriores sigue condicionada al estado global y no valida el bloque fallido.

`historicalDeficits` registra los negativos de la propuesta original únicamente como diagnóstico. `proposals` del adaptador son propuestas históricas no validadas; pueden ser negativas y NO son filas aceptadas del modelo restringido.

## Fuentes reutilizadas y estudio CATERPILLAR/CALZADO

Extracción verificada: 20-11-2026 13:03:38.869 UTC. SHA-256, ruta de evidencia y versiones se conservan en `observed-inventory-study.fixture.json`. No se ejecutaron nuevas consultas.

| Componente | Fuente / campos | Versión del estudio |
|---|---|---|
| Apertura, cierres y movimientos financieros por Colección | `TB_PLAN_FLUJO_INVENTARIO`: `STOCK_INICIAL_VNUEVO`, `STOCK_FINAL_VNUEVO`, `CTO_ACUM_INGRESO`, `CALCULO_AJUSTE_STOCK`, `COSTO` | 20-11-2026 12:17:25.686 UTC |
| Composición y costos observados | `TB_TBX_VENTA_TRX_INV_ERP_CL`: `ANO`, `MES`, `MARCA`, `CLASE`, `COLECCION_ACTUAL`, `GENERO`, `TIPO`, `COSTO` | 11-11-2026 18:09:58.575 UTC |
| Contraste de saldos | `TB_INVENTARIO_HISTORICO`: `VNUEVO`, período y Colección | 13-11-2026 12:25:02.094 UTC |
| Recepciones para contraste posterior | `TB_REPORTE_ACUMULATIVO`, valorización existente de `Cto_en_Bodega_Pesos` y `TC` | 06-10-2026 12:24:22.176 UTC |

En este estudio los ingresos son movimientos financieros publicados de Colección; NO se suman además las recepciones de Reporte, lo que duplicaría entradas. No se declaran recepciones físicas observadas por Tipo. `CALCULO_AJUSTE_STOCK` sigue siendo un residual financiero separado. La validación del significado mensual de cada agregado y su contraste independiente sigue siendo necesaria para aprobación financiera.

Las 24 claves financieras explícitas son únicas y estables para los meses examinados. No se suman saldos iniciales y finales entre meses. Los costos históricos se agregan sobre todas las Colecciones, no solamente INVIERNO-2026.

- Costo neto 2024: 11.406,219064824 MM$ (23 grupos con costo).
- Costo neto 2025: 11.161,009473773 MM$ (22 grupos con costo).
- Denominador combinado: 22.567,228538597 MM$.
- Peso implícito de los años: 50,5432868964% y 49,4567131036%.
- MUJER/BOTIN: numerador 2.600,929482945 MM$, participación aproximada 11,5252498927664%.
- MUJER/BOTA: numerador 18,030643751 MM$, participación aproximada 0,0798974660098%.

BOTA sí tiene una pequeña actividad en 2025 a nivel Marca/Clase anual. Su ausencia de la ventana preferente INVIERNO-2025 del motor detallado no significa ausencia en todas las Colecciones del año. No se debe mezclar esta participación con el 14,988423% de BOTIN dentro de una sola Colección.

### Resultado conjunto real

Estado: **incomplete-data**, sin filas validadas de reconstrucción.

1. UNISEX/ZAPATO tiene costos reales 2026, pero no participación en ninguno de los dos históricos. No se le inventa un porcentaje ni se elimina del conjunto.
2. En enero a septiembre faltan respectivamente 7, 6, 6, 7, 7, 7, 7, 8 y 8 celdas grupo/mes de un universo de 25 grupos. No hay certificados de cero que permitan completar ese universo.
3. El contrato transaccional contiene meses observados 1..9; no se usa Toolbox agregado como si fuera detalle real de octubre.
4. Los costos comerciales conocidos menos financieros difieren materialmente en agosto (-30,432532 MM$) y septiembre (+48,811454 MM$). No se corrigen mediante ponderadores ni ajustes artificiales. Estas sumas conocidas no certifican las celdas ausentes de cada grupo.

### Propuesta diagnóstica MUJER/BOTIN (MM$, no validada)

| Mes | Apertura | Ingresos atribuidos | Ajustes atribuidos | Costo observado | Cierre propuesto |
|---|---:|---:|---:|---:|---:|
| Enero | 651,154933 | 350,105873 | -1,301938 | 52,744740 | 947,214128 |
| Febrero | 947,214128 | 133,229660 | -30,454485 | 66,866912 | 983,122391 |
| Marzo | 983,122391 | 79,374966 | -0,965121 | 172,449833 | 889,082403 |
| Abril | 889,082403 | 0,000000 | -1,386298 | 139,395841 | 748,300265 |
| Mayo | 748,300265 | 12,414686 | -2,089640 | 175,592091 | 583,033220 |
| Junio | 583,033220 | 101,754985 | -1,715538 | 286,255325 | 396,817341 |
| Julio | 396,817341 | 113,763533 | -13,127832 | 123,741230 | 373,711812 |
| Agosto | 373,711812 | 10,276798 | 1,844001 | 83,642465 | 302,190146 |
| Septiembre | 302,190146 | 106,265282 | 47,786451 | 63,639978 | 392,601900 |

Cada fila es `historical-proposal-not-validated`. Los cálculos usan 9 decimales, no los 6 mostrados. Enero parte de 5.649,811841 MM$ para todo Marca/Clase. Son estimaciones de todas las Colecciones, distintas del piloto por INVIERNO-2026. BOTA recibe apertura propuesta 4,514056495 MM$ y cierre septiembre propuesto -60,678337779 MM$: el negativo se conserva como diagnóstico y no se acepta como saldo financiero. No se afirma haber encontrado una redistribución real aprobada mientras el conjunto esté incompleto.

## Diagnóstico puntual de octubre (otra evidencia, no mezclada con el estudio)

Caché Toolbox disponible con ejecución 23-11-2026. La prueba `observed-inventory-october.test.mjs` congela la evidencia y reproduce las funciones actuales sin modificarlas.

- `app/api/flujo-inventario-sales/reader.ts`, `salesQuery` / `monthlyValues`: el escenario E filtra `VENTA_NETA` por origen REAL; conserva `realCost` y el resto de controles.
- `lib/flujo-inventario-sales.ts`, `previousMonthBoundary`: en noviembre el límite anterior es octubre.
- `toolboxSalesForecastForYear`: el forecast comienza en ese mes límite.
- `toolboxScenarioValues`: para ventas usa FR cuando `month >= forecast.firstMonth`. Para costos con registros REAL conserva E/REAL.
- En octubre, `2026E` tiene 454 registros REAL, venta elegible 1.810,453866 MM$ y costo normalizado 799,399445 MM$. `2026FR` tiene cero filas y venta nula. La selección FR deja Pendiente la venta aunque exista el agregado REAL en E.
- `toolboxScenarioMargins` omite el fallback cuando hay registros REAL. Con la venta seleccionada ausente no se completa el margen ni la variación de la hoja.

Mismo mes y ejecución Toolbox, distintos escenarios/orígenes. Un origen REAL agregado no prueba disponibilidad de detalle GT. La regla `>=` y la selección independiente ya existen en HEAD 322f6bb3ac76cea5f040e5048aac75b422df03fe; no fueron introducidas por H4.1/H4.2. No se modifica la planificación general en este hito. La política de corte/fallback comercial debe revisarse aparte con su contrato y regresiones; no se fuerza una venta.

## Validación y futura integración

Ejecutar desde la raíz:

~~~sh
node --no-warnings --test components/flujo-inventario-genero-tipo-coleccion/observed-inventory-distribution.test.mjs components/flujo-inventario-genero-tipo-coleccion/observed-inventory-october.test.mjs
npm run lint -- --incremental false
~~~

Las pruebas incluyen comparación contra búsqueda exhaustiva de 400 problemas enteros de dos grupos y dos meses para verificar factibilidad y mínimo global de desviación absoluta, además de límites, negativos, faltantes, conservación, ceros certificados, anclajes, continuidad de doce meses y la evidencia real bloqueada. No se necesita navegador: no hay integración visual.

Antes de conectar a la hoja se requiere: completar/certificar la cobertura de grupos, decidir cómo tratar segmentos sin referencia de ambos años, validar límites de atribución y representatividad histórica, contrastar los movimientos financieros y resolver o aceptar expresamente diferencias de conciliación. Después un adaptador de presentación podrá consumir resultados conjuntos por Género/Tipo sin ejecutar el modelo por selección aislada. No propagar ediciones, producir forecast ni reemplazar los motores actuales en este hito.


# H4.2B — Cobertura, validación y prueba condicional con datos verificados

## Resultado y límite de uso

El conjunto de 25 grupos NO está validado. La evidencia disponible no certifica 63 ausencias mensuales. No se han completado con cero ni se han eliminado los grupos ausentes. No hay integración visual ni forecast nuevo.

Sí existe una solución no negativa para un subconjunto explícito MUJER/BOTIN + MUJER/BOTA, reutilizando el mismo motor H4.2 con el presupuesto conjunto que ambos recibían en la atribución histórica. Su estado es **PROVISIONAL**, no valida Marca/Clase ni todo MUJER. No se inventaron saldos publicados por Género/Tipo: los controles publicados de ese subconjunto se mantienen nulos. El resto de las atribuciones permanece sin cambios; su cobertura y sus cierres no quedan validados por este experimento.

## Implementación sobre los contratos existentes

- `buildInventoryCoverage`: matriz completa con importes y número de registros; diferencia observado, cero neto registrado, cero certificado, ausencia e invalidez. Clasifica ausencias antes, entre y después de registros, o sin filas durante todo el año; el patrón no es una certificación.
- `InventoryZeroCertificate`: exige control independiente de población/carga completa, alcance Marca/Clase/año/todas las Colecciones/GT/mes, tabla y versión, snapshot exacto y referencia. Un error, contradicción o duplicado no puede reemplazar registros reales. Una declaración libre antigua ya no basta para certificar cero. El código valida el contrato y su compatibilidad, no fabrica el control productor ni una aprobación externa.
- `inventoryFinancialDiagnostics`: conserva los controles publicados y expone diferencias por cobertura, costos entre fuentes, ecuación fuente, continuidad y clasificación, incluso cuando la optimización no puede ejecutarse. No atribuye causalidad a una diferencia de fechas sin evidencia del productor.
- `validateObservedInventory`: separa `validated`, `provisional` e `incomplete-or-infeasible`. Un resultado factible por sí solo es provisional. La aceptación exige revisión documentada de metodología, alcance, cobertura y límites, compatible con escenario, versiones y composición. No existe tolerancia implícita: debe estar expresamente aceptada. Nunca se valida un subconjunto como si fuera el conjunto completo.
- `availablePrefix`: permite reconstruir únicamente el prefijo observado completo antes de una interrupción, utilizando el mismo motor. No salta huecos. El estado del estudio anual sigue siendo incompleto si quedan meses sin cobertura. En este caso real no hay prefijo conjunto completo desde enero.
- `referenceMode: retrospective-observed-2026`: escenario auxiliar explícito, con información temporal marcada como retrospectiva. No modifica la composición histórica predeterminada ni toma meses futuros del forecast.
- `studyObservedInventoryCohort`: adaptador general para un subconjunto declarado de grupos hermanos con presupuesto conjunto fijo. Reutiliza `reconstructObservedInventory`; no es otro motor ni una validación del universo restante. Rechaza anclajes independientes que no tengan presupuestos explícitos, en vez de eliminarlos silenciosamente.
- Los resultados incluyen participación original y participación efectiva de apertura e ingresos. Son indicadores de las cantidades asignadas, no una segunda ponderación. En un subconjunto las participaciones son relativas a ese subconjunto, no al total Marca/Clase.
- `inventoryGenderRows` no entrega un total de MUJER a partir de un subconjunto parcial. Para el conjunto real incompleto, el inventario total de MUJER sigue sin resultado aceptado.

La ausencia de un cierre publicado no bloquea una ecuación calculable con apertura, ingresos, ajustes y costos completos; se calcula como provisional/sin conciliar. Nunca se crea un objetivo publicado ficticio para hacerla parecer conciliada. La ausencia de apertura o de un movimiento indispensable SÍ bloquea el cálculo.

## Matriz de cobertura — extracción existente del 20-11-2026

Fuente comercial versión 11-11-2026 18:09:58.575 UTC. Universo 25 grupos x 9 meses = 225 celdas: 161 con costo registrado no nulo distinto de cero, 1 con cero neto registrado, 63 sin filas, 0 inválidas y 0 certificados independientes. No hay grupos sin clasificación en los movimientos de este corte.

**O:** costo observado; **Z:** cero neto con registros (no ausencia de movimientos certificada); **?:** sin filas y sin certificación. Ningún `?` se usó como cero.

| Género | Tipo | Ene | Feb | Mar | Abr | May | Jun | Jul | Ago | Sep |
|---|---|---|---|---|---|---|---|---|---|---|
| HOMBRE | BOTA | ? | ? | ? | ? | ? | ? | ? | ? | ? |
| HOMBRE | BOTIN | O | O | O | O | O | O | O | O | O |
| HOMBRE | SANDALIA | O | O | O | O | O | O | O | O | O |
| HOMBRE | SLIP ON | O | O | O | O | O | O | O | O | O |
| HOMBRE | ZAPATILLA C/CANA | O | O | O | O | O | O | O | O | O |
| HOMBRE | ZAPATILLA | O | O | O | O | O | O | O | O | O |
| HOMBRE | ZAPATO | O | O | O | O | O | O | O | O | O |
| MUJER | BOTA | O | O | O | O | O | O | O | O | O |
| MUJER | BOTIN | O | O | O | O | O | O | O | O | O |
| MUJER | GUILLERMINA | O | O | O | ? | ? | O | ? | ? | ? |
| MUJER | SANDALIA | O | O | O | O | O | O | O | O | O |
| MUJER | SLIP ON | ? | ? | ? | ? | ? | ? | ? | ? | ? |
| MUJER | ZAPATILLA C/CANA | O | O | O | O | O | O | O | O | O |
| MUJER | ZAPATILLA | O | O | O | O | O | O | O | O | O |
| MUJER | ZAPATO | O | O | O | O | O | ? | O | ? | ? |
| NINA | ZAPATILLA | ? | ? | ? | ? | ? | ? | ? | ? | O |
| NINO | BOTIN | ? | ? | ? | ? | ? | ? | ? | ? | ? |
| NINO | ZAPATILLA | ? | ? | ? | ? | ? | ? | ? | ? | ? |
| UNISEX | BOTA | ? | ? | ? | ? | ? | ? | ? | ? | ? |
| UNISEX | BOTIN | O | O | O | O | O | O | O | O | O |
| UNISEX | SANDALIA | O | O | O | O | O | O | O | O | O |
| UNISEX | SLIP ON | O | O | Z | O | O | O | O | O | ? |
| UNISEX | ZAPATILLA C/CANA | O | O | O | O | O | O | O | O | O |
| UNISEX | ZAPATILLA | O | O | O | O | O | O | O | O | O |
| UNISEX | ZAPATO | ? | O | O | O | O | O | O | O | O |

Cinco grupos no tienen filas durante todo 2026 observado: HOMBRE/BOTA, MUJER/SLIP ON, NINO/BOTIN, NINO/ZAPATILLA y UNISEX/BOTA (45 celdas). Las otras 18 ausencias son MUJER/GUILLERMINA (abril, mayo, julio, agosto, septiembre), MUJER/ZAPATO (junio, agosto, septiembre), NINA/ZAPATILLA (enero–agosto), UNISEX/SLIP ON (septiembre) y UNISEX/ZAPATO (enero).

El contrato histórico existente devuelve `present=false` y costos nulos para un mes sin filas, no un cero certificado. La revisión de calidad también conserva la advertencia existente de registros repetidos en septiembre; no se deduplica ni modifica el costo. Hace falta un control independiente de integridad/cierre de carga de esa población comercial para poder certificar las ausencias. No se creó dicho control ni se ejecutaron consultas nuevas.

## UNISEX/ZAPATO: evidencia y alternativa

El catálogo existente de la MISMA versión comercial abarca años 2022–2026. UNISEX/ZAPATO aparece únicamente en 2026, con INVIERNO-2026 y VERANO-2026; no entrega una equivalencia aprobada hacia otra clasificación. No hay soporte anterior comparable en ese catálogo; no se afirma nada sobre períodos anteriores al alcance disponible.

La alternativa retrospectiva conjunta utiliza costos registrados de 2026 para TODOS los grupos, no un porcentaje añadido aisladamente: UNISEX/ZAPATO tiene numerador 14,858220972 MM$ sobre 8.821,577726604 MM$ de costos registrados (aproximadamente 0,168430426308%). Es una composición de registros posteriores a enero y no mide inventario inicial. El modo histórico no cambia.

El escenario auxiliar tampoco queda completo: cinco grupos que existen en los históricos no tienen costo registrado en 2026, y persisten las 63 ausencias mensuales. No se renormaliza su ausencia como si demostrara inventario cero. Se informa la alternativa calculable para el grupo y el bloqueo del conjunto.

## Tabla 1 — Conciliación Marca/Clase (MM$)

Esta es una **comprobación aritmética de los importes registrados**, no una reconstrucción GT validada. Apertura = arrastre del cálculo anterior, partiendo de la apertura financiera original. Costo = costo comercial registrado; su cobertura por grupo está incompleta. Cierre = apertura + ingresos + ajustes - costo registrado. Diferencia = cierre publicado menos ese cálculo acumulado. Se conservan ambos saldos en el fixture; no se reemplaza el publicado.

| Mes | Apertura del cálculo | Ingresos | Ajustes | Costo registrado | Cierre del cálculo | Diferencia vs. publicado | Estado |
|---|---:|---:|---:|---:|---:|---:|---|
| Enero | 5.649,811841 | 3.037,729128 | -11,296394 | 786,831821 | 7.889,412754 | -0,000000 | Incompleto |
| Febrero | 7.889,412754 | 1.155,980661 | -264,241425 | 699,633346 | 8.081,518644 | -0,000000 | Incompleto |
| Marzo | 8.081,518644 | 688,704948 | -8,373969 | 1.129,480174 | 7.632,369449 | -0,000000 | Incompleto |
| Abril | 7.632,369449 | 0,000000 | -12,028354 | 916,610385 | 6.703,730710 | -0,000000 | Incompleto |
| Mayo | 6.703,730710 | 107,717286 | -18,130977 | 1.009,826310 | 5.783,490710 | -0,000000 | Incompleto |
| Junio | 5.783,490710 | 882,887448 | -14,885039 | 1.931,510119 | 4.719,983000 | 0,000000 | Incompleto |
| Julio | 4.719,983000 | 987,080833 | -113,904966 | 685,249846 | 4.907,909021 | 0,000000 | Incompleto |
| Agosto | 4.907,909021 | 89,167679 | 15,999664 | 726,813631 | 4.286,262733 | -30,432532 | Incompleto |
| Septiembre | 4.286,262733 | 922,021498 | 414,623987 | 935,622095 | 4.687,286122 | 18,378922 | Incompleto |

Los desvíos de precisión de enero–julio son de hasta 0,000000004 MM$ en el quantum documentado, y se conservan exactamente en el fixture. No se inventó una tolerancia financiera para declararlos conciliados; además falta la cobertura GT.

Agosto: costo registrado menos financiero = -30,432532 MM$. Septiembre: +48,811454 MM$. La diferencia acumulada septiembre es +18,378922001 MM$ (publicado menos cálculo con registros). No es otra entrada ni un ajuste nuevo.

El detalle por Colección explica numéricamente estas diferencias: los costos de INVIERNO-2026 y VERANO-2026 coinciden dentro de la precisión de lectura; en otras Colecciones el campo financiero conserva el patrón doble en agosto y cero en septiembre. Se trata de una diferencia entre los valores de las dos fuentes, no de una reasignación por GT. El productor y su regla/corte deben revisarse para explicar el motivo original; no se deduce una transferencia, duplicación de movimientos reales o error de clasificación solamente del patrón.

| Mes | Colección | Costo registrado | Costo financiero | Registrado - financiero |
|---|---|---:|---:|---:|
| Agosto | INVIERNO2017 | 0,049956 | 0,099912 | -0,049956 |
| Agosto | INVIERNO2018 | 0,147630 | 0,295260 | -0,147630 |
| Agosto | INVIERNO2022 | 0,016814 | 0,033628 | -0,016814 |
| Agosto | INVIERNO2023 | 0,052334 | 0,104668 | -0,052334 |
| Agosto | INVIERNO2024 | 1,371318 | 2,742636 | -1,371318 |
| Agosto | INVIERNO2025 | 9,328574 | 18,657148 | -9,328574 |
| Agosto | VERANO2020 | 0,017860 | 0,035720 | -0,017860 |
| Agosto | VERANO2022 | 0,195000 | 0,390000 | -0,195000 |
| Agosto | VERANO2023 | 0,175366 | 0,350732 | -0,175366 |
| Agosto | VERANO2024 | 0,747945 | 1,495890 | -0,747945 |
| Agosto | VERANO2025 | 18,329735 | 36,659470 | -18,329735 |
| Septiembre | INVIERNO2023 | 0,031680 | 0,000000 | 0,031680 |
| Septiembre | INVIERNO2024 | 0,650332 | 0,000000 | 0,650332 |
| Septiembre | INVIERNO2025 | 7,144188 | 0,000000 | 7,144188 |
| Septiembre | INVIERNO2027 | 15,137400 | 0,000000 | 15,137400 |
| Septiembre | VERANO2019 | 0,020000 | 0,000000 | 0,020000 |
| Septiembre | VERANO2021 | -0,044134 | 0,000000 | -0,044134 |
| Septiembre | VERANO2022 | 0,067908 | 0,000000 | 0,067908 |
| Septiembre | VERANO2023 | 0,218814 | 0,000000 | 0,218814 |
| Septiembre | VERANO2024 | 0,725760 | 0,000000 | 0,725760 |
| Septiembre | VERANO2025 | 24,859506 | 0,000000 | 24,859506 |

Las Colecciones sin filas comerciales se conservan como comparación no disponible, incluso cuando su costo financiero publicado es cero. No se las utiliza para certificar costos comerciales cero.

## Tabla 2 — Resultado condicional BOTIN + BOTA (MM$)

**Todas las filas son PROVISIONALES.** El presupuesto de este subconjunto es estimado a partir de su participación histórica conjunta; no es un saldo financiero publicado por Tipo. No valida los otros 23 grupos ni el total MUJER.

Apertura conjunta conservada: 655,668989641 MM$. El optimizador conserva ambas aperturas originales y reasigna 60,678337779 MM$ de los ingresos atribuidos de enero de BOTIN a BOTA. Los demás ingresos atribuidos, los ajustes financieros y los costos reales se conservan en esta reproducción. No se transfirió físicamente inventario.

| Mes | Género | Tipo | Stock inicial | Ingresos | Ajustes | Costo real | Stock final | Estado |
|---|---|---|---:|---:|---:|---:|---:|---|
| Enero | MUJER | BOTIN | 651,154933 | 289,427535 | -1,301938 | 52,744740 | 886,535790 | Provisional |
| Enero | MUJER | BOTA | 4,514056 | 63,105406 | -0,009026 | 0,075672 | 67,534765 | Provisional |
| Febrero | MUJER | BOTIN | 886,535790 | 133,229660 | -30,454485 | 66,866912 | 922,444053 | Provisional |
| Febrero | MUJER | BOTA | 67,534765 | 0,923599 | -0,211122 | 0,258489 | 67,988753 | Provisional |
| Marzo | MUJER | BOTIN | 922,444053 | 79,374966 | -0,965121 | 172,449833 | 828,404065 | Provisional |
| Marzo | MUJER | BOTA | 67,988753 | 0,550258 | -0,006691 | 2,598460 | 65,933861 | Provisional |
| Abril | MUJER | BOTIN | 828,404065 | 0,000000 | -1,386298 | 139,395841 | 687,621927 | Provisional |
| Abril | MUJER | BOTA | 65,933861 | 0,000000 | -0,009610 | 4,558378 | 61,365872 | Provisional |
| Mayo | MUJER | BOTIN | 687,621927 | 12,414686 | -2,089640 | 175,592091 | 522,354882 | Provisional |
| Mayo | MUJER | BOTA | 61,365872 | 0,086063 | -0,014486 | 12,361874 | 49,075575 | Provisional |
| Junio | MUJER | BOTIN | 522,354882 | 101,754985 | -1,715538 | 286,255325 | 336,139003 | Provisional |
| Junio | MUJER | BOTA | 49,075575 | 0,705405 | -0,011893 | 18,462306 | 31,306781 | Provisional |
| Julio | MUJER | BOTIN | 336,139003 | 113,763533 | -13,127832 | 123,741230 | 313,033474 | Provisional |
| Julio | MUJER | BOTA | 31,306781 | 0,788653 | -0,091007 | 14,528282 | 17,476144 | Provisional |
| Agosto | MUJER | BOTIN | 313,033474 | 10,276798 | 1,844001 | 83,642465 | 241,511808 | Provisional |
| Agosto | MUJER | BOTA | 17,476144 | 0,071243 | 0,012783 | 11,802596 | 5,757574 | Provisional |
| Septiembre | MUJER | BOTIN | 241,511808 | 106,265282 | 47,786451 | 63,639978 | 331,923562 | Provisional |
| Septiembre | MUJER | BOTA | 5,757574 | 0,736672 | 0,331274 | 6,825520 | 0,000000 | Provisional |

Todos los cierres del ensayo son >= 0. BOTA termina septiembre exactamente en cero; BOTIN en 331,923562228 MM$. La igualdad de cada fila se verifica con 9 decimales, no con los 6 mostrados. El valor negativo de la propuesta original de BOTA no se recorta: desaparece únicamente tras modificar sus atribuciones estimadas dentro del presupuesto fijo.

La desviación absoluta mínima total es 121,356675558 MM$: cuenta 60,678337779 MM$ adicionales en BOTA y la misma reducción en BOTIN. Esto NO es movimiento adicional ni doble recepción.

**La solución no es única en su interpretación financiera.** Reasignar ese mismo importe de apertura entre ambos grupos, conservando las recepciones originales, produce los mismos cierres y el mismo objetivo mínimo. El desempate del algoritmo es determinista; no demuestra que la mercadería real haya ingresado a BOTA en enero. Se requiere decisión financiera sobre límites y preferencia de atribución apertura/ingresos antes de aceptar una de las soluciones.

El fixture conserva 19 controles de presupuesto: apertura inicial, 9 ingresos y 9 ajustes. En todos, presupuesto del subconjunto + atribución exterior sin cambios = importe financiero del conjunto. Esto no prueba conservación de cierres de los 25 grupos, que siguen sin poder calcularse por cobertura y conciliación pendientes.

## Total MUJER

El total de MUJER NO se infiere sumando solamente BOTIN y BOTA. Siguen sin cobertura MUJER/SLIP ON, parte de GUILLERMINA y parte de ZAPATO. El helper de agregación rechaza el subconjunto como total completo.

| Mes | Género | Tipo | Stock inicial | Ingresos | Ajustes | Costo registrado parcial | Stock final | Estado |
|---|---|---|---|---|---|---:|---|---|
| Enero | MUJER | Todos | — | — | — | 192,089071 | — | Incompleto |
| Febrero | MUJER | Todos | — | — | — | 210,909336 | — | Incompleto |
| Marzo | MUJER | Todos | — | — | — | 357,779754 | — | Incompleto |
| Abril | MUJER | Todos | — | — | — | 267,010452 | — | Incompleto |
| Mayo | MUJER | Todos | — | — | — | 306,965409 | — | Incompleto |
| Junio | MUJER | Todos | — | — | — | 500,849390 | — | Incompleto |
| Julio | MUJER | Todos | — | — | — | 226,040400 | — | Incompleto |
| Agosto | MUJER | Todos | — | — | — | 212,925212 | — | Incompleto |
| Septiembre | MUJER | Todos | — | — | — | 259,116108 | — | Incompleto |

## Decisión para integración

- Meses del conjunto completo validados: ninguno en este corte.
- Ensayo BOTIN+BOTA: enero–septiembre factibles, todos provisionales; no es validación de inventario físico ni del total MUJER.
- Para integrar: controles de cierre de carga/certificados de ausencia cuando correspondan; regla general aceptada para grupos sin participación; límites y criterio apertura/ingresos aprobados; explicación o tratamiento financiero aprobado de diferencias entre fuentes; revisión de calidad de costos observados y aceptación documentada de precisión/conciliación.
- La futura hoja deberá consumir `validation`, alcance y procedencia, no decidir por `status === feasible` únicamente. La cobertura y la aceptación se revalidan al cambiar versión, escenario o composición.
- Octubre, selector de escenarios, forecast, H4.1, motores actuales, 2027, V1, navegación, sesiones, guardado y UI permanecen intactos.

Las nuevas pruebas verifican la matriz real, certificados correctos y obsoletos, cero neto versus ausencia, clasificación, ventana retrospectiva, faltantes, reconciliación por Colección, prefijos completos, estados de aceptación y el ensayo condicional con mínimos no negativos y sus soluciones alternativas. La prueba de búsqueda exhaustiva de H4.2 se conserva. No se requieren pruebas de navegador porque no hay cambios visuales.


# H4.2C — Distribución conjunta del conjunto completo y proyección MUJER

## Qué se implementó y qué NO se certifica

Se extendieron los mismos motor y adaptador, sin crear otro motor ni conectar la interfaz. La simulación auxiliar optimiza los 25 grupos simultáneamente; MUJER se obtiene DESPUÉS de resolver ese conjunto. Conserva los ocho Tipos de MUJER, incluyendo SLIP ON sin registros en el período. La prueba condicional BOTIN+BOTA de H4.2B se conserva como antecedente, pero no alimenta este resultado.

Hay dos niveles deliberadamente separados:

1. **Base estricta histórica:** composición anual 2024/2025, 63 costos sin certificación operacional y UNISEX/ZAPATO sin referencia. Sigue incompleta. No se modificó su método ni se sustituyó en la aplicación.
2. **Ensayo auxiliar explícito:** composición retrospectiva conjunta 2024/2025/2026 con meses comparables; ceros limitados a la población de una fuente auditada. Permite una simulación de 225 filas no negativas, TODAS provisionales. No certifica la carga operacional completa ni mide inventario físico.

Las 63 ausencias se comprobaron como ausencia de filas en dos lecturas exhaustivas del MISMO corte. **No se obtuvieron 63 ceros reales certificados.** En modo estricto siguen siendo desconocidas. En el modo auxiliar, `source-zero-provisional` representa únicamente costo registrado cero en la población leída. La incertidumbre de carga sigue visible y bloquea la validación financiera incluso con una aceptación incompatible o genérica.

## Control de extracción reutilizado (sin BigQuery nuevo)

La extracción verificada tiene dos consultas completas: `commercial` y `commercialBusiness`, misma tabla, filtros Marca/Clase/años equivalentes y versión 11-11-2026 18:09:58.575 UTC. La segunda desagrega por Negocio y permite controlar por Colección/Género/Tipo y por período tanto COSTO como número de transacciones. El lector existente llama `getQueryResults()` con paginación automática y verifica que las versiones no cambien antes/después. Las identidades de ambos jobs se conservan en la evidencia.

`InventoryExtractionProof` identifica exactamente ese contrato y snapshot. No es un certificado de cierre de carga del ERP ni se deriva solamente de una fecha de actualización. `auditInventorySourcePeriods` exige:

- Alcance completo de Marca/Clase, todas las Colecciones, GT y Negocios; mismo snapshot y versión.
- Jobs de consulta diferentes y evidencia de lectura completa/versiones estables; sin errores o cortes presupuestarios del control comercial.
- Unicidad de agregados; registros válidos y tipos clasificados.
- Igualdad exacta de conteos en cada Colección/GT, no solamente en el total.
- Igualdad de costos dentro del límite derivado de las diferencias de cuantización efectivamente registradas.

Un fallo, exclusión, duplicado, versión distinta o control ausente mantiene desconocida la ausencia. No se utiliza Toolbox ni un plan guardado para completar esos costos.

| Mes observado 2026 | Registros consulta GT | Registros control Negocio | Control del corte |
|---|---:|---:|---|
| Enero | 2577 | 2577 | Coincide por Colección/GT |
| Febrero | 2038 | 2038 | Coincide por Colección/GT |
| Marzo | 2338 | 2338 | Coincide por Colección/GT |
| Abril | 2127 | 2127 | Coincide por Colección/GT |
| Mayo | 2170 | 2170 | Coincide por Colección/GT |
| Junio | 2977 | 2977 | Coincide por Colección/GT |
| Julio | 2650 | 2650 | Coincide por Colección/GT |
| Agosto | 2487 | 2487 | Coincide por Colección/GT |
| Septiembre | 3572 | 3572 | Coincide por Colección/GT |

También pasan los controles de los períodos históricos usados. La matriz de 25x9 del apartado H4.2B se conserva: sus 63 `?` significan todavía ausencia sin certificación operacional. El fixture añade la clasificación de lectura auditada para cada una; el modo auxiliar no elimina ninguna categoría.

## Referencia conjunta para grupos sin histórico

La nueva opción **no predeterminada** `matched-retrospective-pooled-2026` combina costos netos registrados de 2024, 2025 y 2026, utilizando exactamente los meses observados de 2026 en TODOS los años. El corte actual contiene enero–septiembre; el código obtiene esos meses de los registros y no fija septiembre. No se aplica un coeficiente 50/50 ni se inserta el porcentaje de UNISEX/ZAPATO aisladamente.

Esta extensión es una hipótesis experimental que requiere aceptación financiera antes de integrarse como política. Usa datos posteriores a enero y cambia las participaciones de todo el conjunto, no solamente BOTA. El modo 2024/2025 anual permanece disponible e intacto. Si un grupo carece de soporte también en las ventanas combinadas, se conserva sin resolver; no se elimina para renormalizar el resto.

| Año | Meses de la referencia auxiliar | Costo neto del conjunto MM$ |
|---|---|---:|
| 2024 | Enero–septiembre | 9.008,691626 |
| 2025 | Enero–septiembre | 8.540,493648 |
| 2026 | Enero–septiembre | 8.821,577727 |

Denominador conjunto exacto: **26370.763001031 MM$**. Las participaciones proceden de esos importes, con el mismo denominador y ventana por grupo.

| Grupo | Numerador MM$ | Participación auxiliar aproximada |
|---|---:|---:|
| MUJER/BOTA | 87,056184 | 0.3301238734753197048734215762% |
| MUJER/BOTIN | 3.477,560203 | 13.18718083094918476811957965% |
| UNISEX/ZAPATO | 14,858221 | 0.05634353837778261523690103785% |

## Restricciones y redistribución

El mismo flujo de costo mínimo H4.2 conserva apertura, ingresos y ajustes del total, fija costos observados y ajustes atribuidos, exige cierres no negativos y arrastra cierres. El criterio sigue siendo desviación monetaria absoluta mínima respecto de la referencia. El desempate es determinista, sin demostrar una asignación física única.

Los cambios se realizan en atribuciones estimadas; no hay transferencias físicas entre productos ni cambios en los registros de costo. El resultado de un Género no recibe inventario adicional sin descontarlo de los demás grupos del mismo total.

| Grupo | Cambio apertura enero MM$ | Cambio ingresos enero MM$ |
|---|---:|---:|
| HOMBRE/SANDALIA | 22,666335 | 2,597648 |
| HOMBRE/ZAPATO | 12,338043 | 22,074143 |
| MUJER/BOTA | 1,361525 | 25,514068 |
| MUJER/SANDALIA | 5,960585 | 0,000000 |
| UNISEX/ZAPATILLA | -47,402551 | -52,356644 |
| UNISEX/ZAPATO | 5,076063 | 2,170786 |

La desviación absoluta total del objetivo es **199.518391 MM$**. Cuenta aumentos y reducciones, no movimientos adicionales. Todos los demás meses conservan las atribuciones de ingresos de la referencia de este ensayo. Los ajustes permanecen separados.

## Resultado mensual MUJER y sus ocho Tipos — MM$

**Todos los resultados son PROVISIONALES.** `0*` en costo significa cero de registros en la fuente auditada, NO cero operacional certificado. Las filas no se presentan como inventario físico observado. Se calculan con nueve decimales y se muestran seis.

| Mes | Género | Tipo | Stock inicial | Ingresos | Ajustes | Costo real / fuente* | Stock final | Estado |
|---|---|---|---:|---:|---:|---:|---:|---|
| Enero | MUJER | BOTA | 20,012903 | 35,542337 | -0,037292 | 0,075672 | 55,442276 | Provisional |
| Enero | MUJER | BOTIN | 745,050904 | 400,590833 | -1,489676 | 52,744740 | 1.091,407321 | Provisional |
| Enero | MUJER | GUILLERMINA | 0,036067 | 0,019392 | -0,000072 | 0,010945 | 0,044442 | Provisional |
| Enero | MUJER | SANDALIA | 29,824846 | 12,831075 | -0,047715 | 31,243120 | 11,365086 | Provisional |
| Enero | MUJER | SLIP ON | 0,238573 | 0,128273 | -0,000477 | 0* | 0,366370 | Provisional |
| Enero | MUJER | ZAPATILLA | 781,155626 | 420,003226 | -1,561865 | 102,133418 | 1.097,463569 | Provisional |
| Enero | MUJER | ZAPATILLA C/CANA | 120,968982 | 65,041281 | -0,241869 | 5,785801 | 179,982592 | Provisional |
| Enero | MUJER | ZAPATO | 6,669296 | 3,585874 | -0,013335 | 0,095374 | 10,146461 | Provisional |
| Febrero | MUJER | BOTA | 55,442276 | 3,816168 | -0,872324 | 0,258489 | 58,127631 | Provisional |
| Febrero | MUJER | BOTIN | 1.091,407321 | 152,441260 | -34,845994 | 66,866912 | 1.142,135674 | Provisional |
| Febrero | MUJER | GUILLERMINA | 0,044442 | 0,007379 | -0,001687 | 0,015581 | 0,034553 | Provisional |
| Febrero | MUJER | SANDALIA | 11,365086 | 4,882751 | -1,116130 | 14,720216 | 0,411491 | Provisional |
| Febrero | MUJER | SLIP ON | 0,366370 | 0,048813 | -0,011158 | 0* | 0,404025 | Provisional |
| Febrero | MUJER | ZAPATILLA | 1.097,463569 | 159,828473 | -36,534611 | 122,681505 | 1.098,075926 | Provisional |
| Febrero | MUJER | ZAPATILLA C/CANA | 179,982592 | 24,750878 | -5,657713 | 6,327859 | 192,747898 | Provisional |
| Febrero | MUJER | ZAPATO | 10,146461 | 1,364572 | -0,311923 | 0,038774 | 11,160337 | Provisional |
| Marzo | MUJER | BOTA | 58,127631 | 2,273579 | -0,027644 | 2,598460 | 57,775106 | Provisional |
| Marzo | MUJER | BOTIN | 1.142,135674 | 90,820767 | -1,104290 | 172,449833 | 1.059,402317 | Provisional |
| Marzo | MUJER | GUILLERMINA | 0,034553 | 0,004397 | -0,000053 | 0,015581 | 0,023316 | Provisional |
| Marzo | MUJER | SANDALIA | 0,411491 | 2,909023 | -0,035371 | 2,177839 | 1,107305 | Provisional |
| Marzo | MUJER | SLIP ON | 0,404025 | 0,029082 | -0,000354 | 0* | 0,432753 | Provisional |
| Marzo | MUJER | ZAPATILLA | 1.098,075926 | 95,221887 | -1,157804 | 169,128446 | 1.023,011563 | Provisional |
| Marzo | MUJER | ZAPATILLA C/CANA | 192,747898 | 14,745967 | -0,179296 | 11,312524 | 196,002044 | Provisional |
| Marzo | MUJER | ZAPATO | 11,160337 | 0,812979 | -0,009885 | 0,097070 | 11,866361 | Provisional |
| Abril | MUJER | BOTA | 57,775106 | 0,000000 | -0,039708 | 4,558378 | 53,177019 | Provisional |
| Abril | MUJER | BOTIN | 1.059,402317 | 0,000000 | -1,586201 | 139,395841 | 918,420276 | Provisional |
| Abril | MUJER | GUILLERMINA | 0,023316 | 0,000000 | -0,000077 | 0* | 0,023239 | Provisional |
| Abril | MUJER | SANDALIA | 1,107305 | 0,000000 | -0,050807 | 0,681939 | 0,374559 | Provisional |
| Abril | MUJER | SLIP ON | 0,432753 | 0,000000 | -0,000508 | 0* | 0,432245 | Provisional |
| Abril | MUJER | ZAPATILLA | 1.023,011563 | 0,000000 | -1,663067 | 109,970798 | 911,377698 | Provisional |
| Abril | MUJER | ZAPATILLA C/CANA | 196,002044 | 0,000000 | -0,257541 | 12,261743 | 183,482760 | Provisional |
| Abril | MUJER | ZAPATO | 11,866361 | 0,000000 | -0,014199 | 0,141754 | 11,710408 | Provisional |
| Mayo | MUJER | BOTA | 53,177019 | 0,355600 | -0,059855 | 12,361874 | 41,110891 | Provisional |
| Mayo | MUJER | BOTIN | 918,420276 | 14,204873 | -2,390965 | 175,592091 | 754,642094 | Provisional |
| Mayo | MUJER | GUILLERMINA | 0,023239 | 0,000688 | -0,000116 | 0* | 0,023811 | Provisional |
| Mayo | MUJER | SANDALIA | 0,374559 | 0,454987 | -0,076583 | 0,752963 | 0,000000 | Provisional |
| Mayo | MUJER | SLIP ON | 0,432245 | 0,004549 | -0,000766 | 0* | 0,436028 | Provisional |
| Mayo | MUJER | ZAPATILLA | 911,377698 | 14,893233 | -2,506829 | 96,373584 | 827,390518 | Provisional |
| Mayo | MUJER | ZAPATILLA C/CANA | 183,482760 | 2,306351 | -0,388205 | 21,808448 | 163,592458 | Provisional |
| Mayo | MUJER | ZAPATO | 11,710408 | 0,127154 | -0,021403 | 0,076449 | 11,739711 | Provisional |
| Junio | MUJER | BOTA | 41,110891 | 2,914622 | -0,049139 | 18,462306 | 25,514068 | Provisional |
| Junio | MUJER | BOTIN | 754,642094 | 116,427964 | -1,962917 | 286,255325 | 582,851816 | Provisional |
| Junio | MUJER | GUILLERMINA | 0,023811 | 0,005636 | -0,000095 | 0,016281 | 0,013071 | Provisional |
| Junio | MUJER | SANDALIA | 0,000000 | 3,729231 | -0,062873 | 3,441763 | 0,224595 | Provisional |
| Junio | MUJER | SLIP ON | 0,436028 | 0,037281 | -0,000629 | 0* | 0,472681 | Provisional |
| Junio | MUJER | ZAPATILLA | 827,390518 | 122,069994 | -2,058039 | 168,509730 | 778,892743 | Provisional |
| Junio | MUJER | ZAPATILLA C/CANA | 163,592458 | 18,903638 | -0,318706 | 24,163984 | 158,013406 | Provisional |
| Junio | MUJER | ZAPATO | 11,739711 | 1,042201 | -0,017571 | 0* | 12,764340 | Provisional |
| Julio | MUJER | BOTA | 25,514068 | 3,258589 | -0,376027 | 14,528282 | 13,868348 | Provisional |
| Julio | MUJER | BOTIN | 582,851816 | 130,168134 | -15,020854 | 123,741230 | 574,257866 | Provisional |
| Julio | MUJER | GUILLERMINA | 0,013071 | 0,006301 | -0,000727 | 0* | 0,018645 | Provisional |
| Julio | MUJER | SANDALIA | 0,224595 | 4,169334 | -0,481124 | 1,489471 | 2,423335 | Provisional |
| Julio | MUJER | SLIP ON | 0,472681 | 0,041681 | -0,004810 | 0* | 0,509553 | Provisional |
| Julio | MUJER | ZAPATILLA | 778,892743 | 136,476004 | -15,748755 | 66,609193 | 833,010799 | Provisional |
| Julio | MUJER | ZAPATILLA C/CANA | 158,013406 | 21,134538 | -2,438837 | 19,652538 | 157,056569 | Provisional |
| Julio | MUJER | ZAPATO | 12,764340 | 1,165195 | -0,134459 | 0,019685 | 13,775392 | Provisional |
| Agosto | MUJER | BOTA | 13,868348 | 0,294364 | 0,052819 | 11,802596 | 2,412934 | Provisional |
| Agosto | MUJER | BOTIN | 574,257866 | 11,758703 | 2,109905 | 83,642465 | 504,484009 | Provisional |
| Agosto | MUJER | GUILLERMINA | 0,018645 | 0,000569 | 0,000102 | 0* | 0,019316 | Provisional |
| Agosto | MUJER | SANDALIA | 2,423335 | 0,376636 | 0,067581 | 2,707674 | 0,159878 | Provisional |
| Agosto | MUJER | SLIP ON | 0,509553 | 0,003765 | 0,000676 | 0* | 0,513993 | Provisional |
| Agosto | MUJER | ZAPATILLA | 833,010799 | 12,328523 | 2,212149 | 102,180459 | 745,371013 | Provisional |
| Agosto | MUJER | ZAPATILLA C/CANA | 157,056569 | 1,909183 | 0,342571 | 12,592018 | 146,716305 | Provisional |
| Agosto | MUJER | ZAPATO | 13,775392 | 0,105258 | 0,018887 | 0* | 13,899536 | Provisional |
| Septiembre | MUJER | BOTA | 2,412934 | 3,043813 | 1,368773 | 6,825520 | 0,000000 | Provisional |
| Septiembre | MUJER | BOTIN | 504,484009 | 121,588642 | 54,677215 | 63,639978 | 617,109888 | Provisional |
| Septiembre | MUJER | GUILLERMINA | 0,019316 | 0,005886 | 0,002647 | 0* | 0,027849 | Provisional |
| Septiembre | MUJER | SANDALIA | 0,159878 | 3,894530 | 1,751332 | 3,740392 | 2,065347 | Provisional |
| Septiembre | MUJER | SLIP ON | 0,513993 | 0,038934 | 0,017508 | 0* | 0,570436 | Provisional |
| Septiembre | MUJER | ZAPATILLA | 745,371013 | 127,480755 | 57,326840 | 180,852898 | 749,325710 | Provisional |
| Septiembre | MUJER | ZAPATILLA C/CANA | 146,716305 | 19,741543 | 8,877577 | 4,057320 | 171,278105 | Provisional |
| Septiembre | MUJER | ZAPATO | 13,899536 | 1,088396 | 0,489441 | 0* | 15,477374 | Provisional |

## Total MUJER — suma de todos sus Tipos, posterior al reparto de los 25 grupos

| Mes | Stock inicial | Ingresos | Ajustes | Costo registrado | Stock final | Estado |
|---|---:|---:|---:|---:|---:|---|
| Enero | 1.703,957196 | 937,742292 | -3,392300 | 192,089071 | 2.446,218117 | Provisional |
| Febrero | 2.446,218117 | 347,140295 | -79,351540 | 210,909336 | 2.503,097536 | Provisional |
| Marzo | 2.503,097536 | 206,817680 | -2,514698 | 357,779754 | 2.349,620765 | Provisional |
| Abril | 2.349,620765 | 0,000000 | -3,612108 | 267,010452 | 2.078,998205 | Provisional |
| Mayo | 2.078,998205 | 32,347436 | -5,444721 | 306,965409 | 1.798,935510 | Provisional |
| Junio | 1.798,935510 | 265,130568 | -4,469968 | 500,849390 | 1.558,746720 | Provisional |
| Julio | 1.558,746720 | 296,419778 | -34,205592 | 226,040400 | 1.594,920506 | Provisional |
| Agosto | 1.594,920506 | 26,777000 | 4,804689 | 212,925212 | 1.413,576984 | Provisional |
| Septiembre | 1.413,576984 | 276,882499 | 124,511333 | 259,116108 | 1.555,854709 | Provisional |

La suma exacta de los ocho Tipos coincide con MUJER en cada concepto y mes. La suma de MUJER más los demás Géneros coincide con los controles del modelo completo. SLIP ON puede conservar inventario estimado aunque no tenga costo registrado: no se confunde ausencia de ventas con inventario cero.

BOTIN y BOTA cierran todos los meses >=0; BOTA llega exactamente a cero en septiembre. El cierre de BOTIN es distinto de 331,923562 MM$ del ensayo anterior porque ahora se optimizan los 25 grupos con una referencia auxiliar distinta. No se cambiaron sus salidas observadas ni se reutilizó aquel cierre como constante.

## Conciliación Marca/Clase y comparación agosto–septiembre

| Mes | Apertura del modelo | Ingresos | Ajustes | Costos registrados | Cierre modelo | Cierre publicado | Publicado - modelo | Comprobación |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| Enero | 5.649,811841 | 3.037,729128 | -11,296394 | 786,831821 | 7.889,412754 | 7.889,412754 | -0,000000 | Dentro de precisión; provisional |
| Febrero | 7.889,412754 | 1.155,980661 | -264,241425 | 699,633346 | 8.081,518644 | 8.081,518644 | -0,000000 | Dentro de precisión; provisional |
| Marzo | 8.081,518644 | 688,704948 | -8,373969 | 1.129,480174 | 7.632,369449 | 7.632,369449 | -0,000000 | Dentro de precisión; provisional |
| Abril | 7.632,369449 | 0,000000 | -12,028354 | 916,610385 | 6.703,730710 | 6.703,730710 | -0,000000 | Dentro de precisión; provisional |
| Mayo | 6.703,730710 | 107,717286 | -18,130977 | 1.009,826310 | 5.783,490710 | 5.783,490710 | -0,000000 | Dentro de precisión; provisional |
| Junio | 5.783,490710 | 882,887448 | -14,885039 | 1.931,510119 | 4.719,983000 | 4.719,983000 | 0,000000 | Dentro de precisión; provisional |
| Julio | 4.719,983000 | 987,080833 | -113,904966 | 685,249846 | 4.907,909021 | 4.907,909021 | 0,000000 | Dentro de precisión; provisional |
| Agosto | 4.907,909021 | 89,167679 | 15,999664 | 726,813631 | 4.286,262733 | 4.255,830201 | -30,432532 | Diferencia pendiente |
| Septiembre | 4.286,262733 | 922,021498 | 414,623987 | 935,622095 | 4.687,286122 | 4.705,665044 | 18,378922 | Diferencia pendiente |

La tolerancia numérica se deriva de las conversiones de frontera de ese corte: una cota de quantum por importe cuyo redondeo tuvo diferencia no nula, acumulada según las operaciones de la ecuación. No es una tolerancia financiera aprobada ni reduce las diferencias guardadas. Enero–julio pasan esa comprobación aritmética. Agosto y septiembre no pasan. Todos los meses siguen provisionales por cobertura operacional no certificada y atribuciones estadísticas.

Los costos de las Colecciones INVIERNO-2026 y VERANO-2026 coinciden en el corte revisado. En otras Colecciones quedan los patrones ya localizados de agosto financiero doble y septiembre financiero cero. Se compararon ambos meses por la MISMA identidad de Colección y sus versiones se conservan. El agregado mensual comercial menos financiero es -30,432532 MM$ en agosto y +48,811454 MM$ en septiembre. Su neto acumulado es +18,378922 MM$: no es un simple desplazamiento que conserve el total de esos dos meses.

| Colección con diferencia material | Agosto: comercial - financiero | Septiembre: comercial - financiero | Neto dos meses |
|---|---:|---:|---:|
| INVIERNO2017 | -0,049956 | 0,000000 | -0,049956 |
| INVIERNO2018 | -0,147630 | 0,000000 | -0,147630 |
| INVIERNO2022 | -0,016814 | 0,000000 | -0,016814 |
| INVIERNO2023 | -0,052334 | 0,031680 | -0,020654 |
| INVIERNO2024 | -1,371318 | 0,650332 | -0,720986 |
| INVIERNO2025 | -9,328574 | 7,144188 | -2,184386 |
| INVIERNO2027 | 0,000000 | 15,137400 | 15,137400 |
| VERANO2019 | 0,000000 | 0,020000 | 0,020000 |
| VERANO2020 | -0,017860 | 0,000000 | -0,017860 |
| VERANO2021 | 0,000000 | -0,044134 | -0,044134 |
| VERANO2022 | -0,195000 | 0,067908 | -0,127092 |
| VERANO2023 | -0,175366 | 0,218814 | 0,043448 |
| VERANO2024 | -0,747945 | 0,725760 | -0,022185 |
| VERANO2025 | -18,329735 | 24,859506 | 6,529771 |

Los ceros de comparación por Colección sin filas se identifican también como lectura de fuente provisional. No se certifica que el movimiento original esté completo. Incluso si alguna diferencia se compensara exactamente entre meses, el motor solo la clasifica como patrón compatible con un desfase NO demostrado; no desplaza costos ni propone un asiento. No hay una regla existente demostrada que permita corregir el origen. Sigue pendiente la definición/productor que explique el campo financiero en esas Colecciones y su corte frente al transaccional.

## Estado de validación y conexión futura

- **Control matemático:** las 225 filas conservan su ecuación, los totales y cierres >=0; ninguna salida registrada se modifica.
- **Conciliación aritmética:** enero–julio dentro de precisión; agosto–septiembre con diferencias materiales preservadas.
- **Validación operacional/financiera:** ningún mes se declara plenamente validado en el escenario auxiliar. Los 63 ceros son de fuente, no certificados de carga completa. Las participaciones retrospectivas tampoco son mediciones de inventario ni una metodología oficial aceptada.
- **Incompleto:** permanece la base estricta cuando faltan certificados o referencias. Un fallo del control de extracción impide incluso usar cero provisional. No se salta un mes desconocido.
- **Inviable:** el mismo motor informa faltantes y no entrega saldos negativos como solución válida. No se truncan negativos ni se fabrican ingresos/ajustes.

Antes de conectar la hoja deben aceptarse expresamente la referencia retrospectiva y sus límites, definir qué control productor certifica la carga comercial por período y resolver o aceptar con regla documentada las discrepancias de origen. La vista deberá consumir el alcance, `costEvidence`, `technical` y `validation`, no solo un número o el estado factible.

No cambian los motores actuales, H4.1, V1, 2027, octubre, forecast, navegación, UI, sesiones ni guardado. No se ejecutaron consultas ni escrituras BigQuery; la prueba reutiliza datos y metadatos existentes. El código no hace llamadas de red. La evidencia durable está en `h42c` del fixture existente.


## H4.2D — Conexión provisional de las hojas intermedias (23-11-2026)

El selector Género/Tipo conserva la única `MonthlyPlanningGrid`. `IntermediatePlanningSheet` consume el GET autenticado existente `/api/flujo-inventario-gtc/history?detalle=inventario-observado-2026`, con Marca/Clase/2026 y todas las dimensiones. El nuevo lector reutiliza las cuatro consultas existentes de financiero, inventario histórico, comercial y comercial por Negocio. No cambia SQL ni utiliza planes guardados, Toolbox o fixtures en producción.

`buildObservedPlanningSnapshot` prepara y ejecuta el motor H4.2C sobre todos los hermanos. Reutiliza su referencia auxiliar retrospectiva de los mismos meses de 2024/2025/2026 y sus ceros de fuente auditados provisionales. La conexión no modifica aquella metodología ni declara certificados esos ceros. Stock e ingresos siguen siendo atribuciones estadísticas; los ajustes preservan el componente financiero original. Las cuatro identidades y versiones deben verificarse antes/después de la extracción. Los registros financieros duplicados o de cobertura incompatible bloquean el cálculo mediante los controles existentes.

El resultado se comparte por Marca/Clase/año, método y revisión. Género/Tipo solo proyectan/suman esa solución; nunca optimizan aparte. El cliente y servidor deduplican solicitudes y revalidan las fuentes a los 30 segundos; el paquete expira a los cinco minutos. La navegación no inicia consultas por cada Tipo. Una denegación se comparte durante 30 segundos; Reintentar la omite. El lector puede recuperar una extracción completa todavía vigente del lector de Colección, comprobando las cuatro versiones y conservando sus jobs independientes; la reutilización es unidireccional y no rellena el caché de Colección con paquetes parciales.

La validación de respuesta comprueba contexto, versiones, método, cobertura conjunta, continuidad, ecuación, costos comerciales originales, no negatividad, conservación de totales y diferencias de conciliación. No admite un paquete de otro contexto, vencido o alterado. Un fallo de autenticación vacía el caché y las respuestas tardías de una revisión anterior no vuelven a publicarse. No existe fallback al fixture. En caso de error se conserva el histórico comercial ya disponible mediante su contrato existente, con las filas financieras neutras y el motivo de indisponibilidad.

Los datos nuevos son solo lectura. Se conservan once conceptos, doce meses, H1/H2/anual y tres desgloses observados Por negocio. Ventas/costos registrados no se ponderan. Un costo sin registros solo se muestra como cero cuando el motor lo identifica como `source-zero-provisional`; no crea ventas ni certifica carga operacional. Días Financieros reutiliza la fórmula vigente y requiere costos YTD utilizables de todos los grupos seleccionados: un cero de fuente no certificado mantiene ese indicador sin valor. Se respetan las reglas existentes de flujos y saldos en los totales; no se completa H2/anual con meses ausentes. Octubre–diciembre no reciben forecast en esta integración.

Los controles de saldo publicado frente a modelo permanecen en tooltips y el detalle plegable de procedencia/conciliación. La pantalla muestra: «Simulación provisional de inventario · Distribución histórica ajustada · Pendiente de validación financiera». No presenta una distribución factible como inventario físico observado o aprobado.

### Comprobación actual de disponibilidad y presupuesto

El 23-11-2026 se comprobaron las cuatro consultas por dry run con `maximumBytesBilled=100000000`. La financiera estima 2.782.728 bytes y la de inventario histórico 5.046.269. La comercial con unidades estima 222.992.210 y la de Negocio 240.398.406: ambas exceden 100 MB. Todas las estimaciones se obtienen antes de cualquier job de datos. Resultado actual en caché frío: HTTP 413, cero SELECT ejecutados, cero bytes de datos procesados/facturados y cero escrituras. La suma de estimaciones es 471.219.613 bytes; no es consumo facturado.

Por tanto, la integración está implementada pero su disponibilidad actual en caché frío está bloqueada por presupuesto. No se elevó el límite ni se reutilizó la extracción de noviembre silenciosamente. Para mostrar cifras actuales hace falta una lectura compatible que quepa en el presupuesto, un paquete vigente ya disponible en el lector existente, o una autorización específica posterior de presupuesto. Esta limitación no es un rechazo financiero del reparto.

### Evidencia de pruebas

`h42d` del fixture contiene exclusivamente para pruebas el paquete construido con la extracción verificada del 20-11-2026 y el mismo constructor de producción. El navegador usa respuestas interceptadas, fecha congelada y un rótulo visible que identifica ese corte. Verifica MUJER, BOTIN, BOTA, retorno al detalle con edición/restauración, igualdad general/Colección/2027 antes/después, una sola lectura conjunta, escritorio/móvil y denegaciones de presupuesto/contexto. No prueba que el servicio actual tenga autorización para leer 240 MB.

Sobre ese corte: nueve meses, 25 grupos, 225 filas conjuntas y ocho Tipos de MUJER. La apertura enero de MUJER es 1.703,957196 MM$ y su cierre septiembre 1.555,854709. BOTIN cierra septiembre en 617,109888 y BOTA en cero. La suma de Tipos conserva MUJER y los Géneros conservan Marca/Clase modelado. Se preservan las diferencias de costos de agosto (-30,432532) y septiembre (+48,811454), y el cierre publicado menos modelo de septiembre (+18,378922 MM$). No se genera un ajuste para conciliarlas.

Para H4.3 se necesitarán insumos futuros compatibles, apertura desde el último cierre utilizable, ingresos/ajustes proyectados con procedencia válida, pesos/grupos comercialmente compatibles y aplicación de H4.1 solo a salidas todavía proyectadas. No se implementa forecast ni edición jerárquica en H4.2D.

### Archivos de H4.2D y verificación final

- `app/api/flujo-inventario-gtc/history/handler.ts`
- `app/api/flujo-inventario-gtc/history/observed-reader.test.mjs`
- `app/api/flujo-inventario-gtc/history/observed-reader.ts`
- `app/api/flujo-inventario-gtc/history/route.ts`
- `app/api/flujo-inventario-gtc/history/segment-reader.ts`
- `components/flujo-inventario-genero-tipo-coleccion/flujo-inventario-gtc.tsx`
- `components/flujo-inventario-genero-tipo-coleccion/intermediate-planning-rows.ts`
- `components/flujo-inventario-genero-tipo-coleccion/intermediate-planning-sheet.tsx`
- `components/flujo-inventario-genero-tipo-coleccion/monthly-planning-grid.tsx`
- `components/flujo-inventario-genero-tipo-coleccion/observed-inventory-client.ts`
- `components/flujo-inventario-genero-tipo-coleccion/observed-inventory-distribution.md`
- `components/flujo-inventario-genero-tipo-coleccion/observed-inventory-planning.browser.mjs`
- `components/flujo-inventario-genero-tipo-coleccion/observed-inventory-planning.test.mjs`
- `components/flujo-inventario-genero-tipo-coleccion/observed-inventory-planning.ts`
- `components/flujo-inventario-genero-tipo-coleccion/observed-inventory-presentation.ts`
- `components/flujo-inventario-genero-tipo-coleccion/observed-inventory-study.fixture.json`
- `components/flujo-inventario-genero-tipo-coleccion/use-observed-inventory-planning.ts`

Verificación final: 1.071 pruebas automatizadas aprobadas, cero fallos y una integración de escritura BigQuery omitida; 31 pruebas de la conexión/lector incluidas en esa suite. Ocho recorridos de navegador aprobados con respuestas interceptadas y cortes identificados; TypeScript y el comando lint del repositorio (`tsc --noEmit`) sin errores. Los motores H4.1, H4.2C, reconstrucción de Colección y 2027 conservan sus bytes anteriores a esta tarea. No hay cambios de rama, commits, push, credenciales o configuración. La única red de datos realizada por esta tarea fueron metadatos y cuatro dry runs; ninguna lectura ejecutada de datos ni escritura.
