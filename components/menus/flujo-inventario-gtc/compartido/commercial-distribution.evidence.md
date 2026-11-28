# Hito 12.6 — distribución comercial experimental con signos

Se agregó una modalidad optativa. **Conservadora** sigue siendo el valor predeterminado y reproduce el Hito 12.4. **Experimental con movimientos negativos** conserva cada saldo histórico con su signo, incluidos pesos superiores al 100%, y reparte algebraicamente los mismos importes efectivos de V1.

## Selección, integridad y conciliación

Se mantienen los dos años históricos disponibles, su prioridad descendente, el mismo mes y las correspondencias temporales originales. En modo experimental un saldo negativo no invalida por sí solo la referencia. Sí continúan bloqueados los agregados duplicados, BRICK ambiguo, valores no finitos, versiones incompatibles, períodos advertidos y denominadores no positivos. No se agregó diciembre 2024 ni se habilitó diciembre 2025.

La participación es venta neta histórica de Colección / total neto histórico del negocio. El mismo peso multiplica la venta y el costo efectivos V1. El margen proviene de `businessPlanTotals`, sin promediar porcentajes ni sustituir el costo financiero por una nueva fórmula.

Se verifican participaciones con tolerancia 1e-10 y ventas/costos con tolerancia 0,000001 MM CLP (1 CLP), antes de redondear. Una composición numéricamente inestable queda bloqueada. Los componentes de fuente sin correspondencia conservan su saldo y signo en residual; una edición que excede el importe disponible no puede fabricar un residual negativo compensatorio.

El costo compartido es una hipótesis de margen por negocio, **no una reproducción de los costos históricos asociados a cada movimiento negativo**. La fuente no certifica que todos esos movimientos sean devoluciones.

## Escenario y ediciones

La modalidad se registra en el reducer local existente para Marca/Clase/Año y se aplica conjuntamente a todas las colecciones. La identidad del reparto incorpora modalidad, escenario efectivo V1, versiones, datos y decisiones activas. Una confirmación anual de otra modalidad se rechaza.

Las ediciones comerciales y adopciones se conservan separadas por modalidad; cambiar de modalidad restaura únicamente sus decisiones comerciales. Apertura, ingresos, ajustes e hipótesis explícitas de generación se mantienen en el mismo escenario financiero. Las nuevas referencias válidas prevalecen sobre ceros supuestos, conservando su procedencia.

Los negativos derivados se muestran con signo, incluidos los totales negativos. Su negocio queda sin edición manual para evitar que el helper compartido invalide o pierda el signo. No se habilitó la entrada general de ventas o costos manuales negativos. Las ediciones positivas de otros negocios y la restauración continúan disponibles. Un exceso manual conserva la decisión, avisa la discrepancia y bloquea una nueva generación experimental hasta resolverla.

No se modificaron el motor ni las fórmulas de inventario o Días Financieros.

## Piloto real reproducido — MM CLP salvo días

Referencias reutilizadas: CATERPILLAR/CALZADO, Toolbox 2027_E, composición comercial 2026/2025, versión 2026-11-11T18:09:58.575Z; plan antecedente 2026 efa17be3-863f-4f06-9d85-db301c1e9557. Sin ediciones agregadas de 2027. Apertura experimental aceptada: 3.051,753497 MM CLP.

| Indicador | Conservador | Experimental |
|---|---:|---:|
| Ventas INVIERNO-2027 | 10.082,382474 | 13.281,556352 |
| Costos INVIERNO-2027 | 4.250,537094 | 5.622,598617 |
| Residual comercial conjunto | 9.345,765343 | 2.260,536705 |
| Residual de costos conjunto | 4.051,537434 | 995,901143 |
| Stock final diciembre | 4.362,38 | 2.990,31 |
| Días Financieros enero | 678,448223 | 311,839554 |
| Días Financieros febrero | 1.357,021616 | 348,429550 |
| Días Financieros diciembre | 369,472555 | 191,461577 |
| Combinaciones asignadas | 30/48 | 44/48 |
| Aperturas y cierres | 12 y 12 | 12 y 12 |

Ingresos H11: 5.561,141686 MM CLP para la colección; 10.077,676168 MM CLP agregados, sin cambios mes a mes.

## Por qué difiere de la exploración de Hito 12.5

La exploración de 13.298,18 MM CLP congelaba las 30 combinaciones anteriores y agregaba solo las 14 pendientes. El modo implementado selecciona consistentemente la referencia más reciente en todo el conjunto: siete composiciones ahora admitidas vuelven de 2025 a 2026. No se elige el año que maximiza ventas.

| Mes | Negocio | Referencia conservadora | Referencia experimental | Venta INVIERNO-2027 antes | Venta experimental |
|---|---|---|---|---:|---:|
| Enero | BRICK & LIFE | 2025 | 2026 | 595,022434 | 498,083352 |
| Febrero | MARKETPLACE | 2025 | 2026 | 45,572537 | 44,353523 |
| Marzo | BRICK & LIFE | 2025 | 2026 | 945,796622 | 1.043,726384 |
| Mayo | ECOMMERCE | 2025 | 2026 | 531,147752 | 552,766406 |
| Mayo | MARKETPLACE | 2025 | 2026 | 289,637455 | 299,135671 |
| Agosto | BRICK & LIFE | 2025 | 2026 | 338,879168 | 278,160681 |
| Agosto | MARKETPLACE | 2025 | 2026 | 39,584833 | 52,795308 |

Los otros 23 repartos que conservan su referencia mantienen exactamente colecciones, ventas, costos y pesos en ambos modos. El modo conservador conserva los 30 casos y todos sus importes anteriores.

## Conservación conjunta

| Variable MM CLP | V1 efectivo | Suma algebraica asignada | Residual |
|---|---:|---:|---:|
| Ventas | 26.753,827613 | 24.493,290909 | 2.260,536705 |
| Costos | 11.575,947502 | 10.580,046359 | 995,901143 |

Las asignaciones incluyen ventas negativas por -4,226760 y costos negativos por -1,886497 MM CLP; no se usan sumas absolutas. Las 48 combinaciones negocio/mes concilian dentro de 1 CLP. Las 44 composiciones utilizadas suman 100% dentro de 1e-10.

Todo el residual restante pertenece a los cuatro negocios de diciembre. Sus importes se mantienen sin asignación; al generar, las celdas pendientes de la colección conservan la política explícita de simulación ya existente. No se certifican como ventas observadas cero.

## Interfaz y verificación

Encima del bloque anual aparece `Distribución comercial`: Conservadora / Experimental con movimientos negativos. El cambio es explícito y recalcula la misma hoja. El detalle existente muestra período histórico, pesos, presencia de negativos, pesos superiores al 100%, residual y estado. La advertencia experimental no llama a los movimientos devoluciones confirmadas.

- Pruebas comerciales focalizadas: 38/38 aprobadas.
- Suite final: 736 pruebas, 735 aprobadas, 1 integración BigQuery con escritura omitida, 0 fallidas.
- TypeScript/lint: aprobado. `npm run lint` ejecuta `tsc --noEmit`; no hay ESLint independiente.
- Build: aprobado, Next.js 16.3.4.
- `git diff --check`: aprobado; revisión adicional de archivos sin seguimiento editados.
- Edge con componentes reales y respuestas reales previamente obtenidas: dos modos, 12 aperturas/cierres, H1/H2/anual, indicadores, ingresos H11, edición y restauración, aislamiento de decisiones por modalidad, negativo visible/protegido en VERANO-2024, restauración sin pérdida de signo y exceso manual que bloquea generación.
- Regresión de navegador con respuestas sintéticas: paridad V1/V2 tanto en apertura directa 2027 como en recorrido 2026 → 2027, ediciones/restauración, cambios agregados, caché y bloqueo de consulta.
- No hubo nuevas consultas BigQuery: 0 bytes adicionales procesados/facturados. No se alteraron APIs, límites, autenticación, guardado ni fuentes.
- Se reprodujeron datos reales almacenados; los metadatos de navegación fueron controlados. No se validó una sesión corporativa autenticada ni se certificó comercialmente la metodología.

## Archivos de este hito

- `commercial-distribution.ts`: modo optativo, identidad, signos, conciliación y procedencia.
- `collection-planning-state.ts`: selección compartida y archivo/restauración de decisiones comerciales por modo; restricciones de edición y confirmación.
- `use-collection-planning.ts`: conexión de la modalidad al reparto conjunto existente.
- `flujo-inventario-gtc-proyecciones.tsx`: selector, advertencia, detalle y bloqueo ante discrepancias.
- `flujo-inventario-gtc-planificacion.tsx`: visualización de derivados negativos y límites de edición.
- `commercial-distribution.test.mjs`: pruebas focalizadas ampliadas sin eliminar las anteriores.
- `commercial-distribution.real.browser.mjs`: comparación reproducible de ambos modos con los lectores reales almacenados.
- Este archivo: evidencia, conservando íntegramente los informes anteriores.

Pendientes: validar comercialmente los movimientos negativos y el margen compartido; investigar diciembre por separado. No se incorporó diciembre 2024. V1, bibliotecas compartidas, motor, H11 y metodología de apertura permanecen sin cambios.

---

# Evidencia anterior a Hito 12.6 (conservada)

# Hito 12.4 — fallback histórico comercial verificado

Cambio limitado a la selección histórica de V2. Las devoluciones netas negativas rechazan la composición completa del negocio/mes, conservando filas y denominador. Ahora permiten evaluar el siguiente año disponible, en orden descendente. También un denominador no positivo puede buscar otro año; la ausencia de filas y los períodos advertidos conservan su fallback existente. La primera composición elegible termina la búsqueda.

Los duplicados normalizados, alias BRICK simultáneos, valores inválidos y denominadores no finitos mantienen el bloqueo de integridad. Versiones históricas incompatibles y detalle financiero V1 discrepante siguen bloqueando el reparto. No se filtran negativos, no se utiliza ABS y no se cambian normalización, cohortes, costos, fórmulas, ingresos H11 ni apertura H8.

## Alcance de la evidencia

Se reutilizaron las respuestas reales obtenidas en Hito 12.2: 613 grupos comerciales de 2025/2026, versión 2026-11-11T18:09:58.575Z; totales efectivos Toolbox 2027_E y referencias H11 previamente comprobados. Antecedente de apertura: plan guardado 2026 efa17be3-863f-4f06-9d85-db301c1e9557, agregado 4.972,26 MM CLP. La apertura experimental aceptada permanece en 3.051,753497 MM CLP.

**Ninguna nueva consulta BigQuery en Hito 12.4: 0 bytes adicionales procesados/facturados.** Se ejecutaron el reducer, adaptador y motor existentes y los componentes reales de la hoja en Edge, con esas respuestas reproducidas localmente. Los metadatos de navegación fueron controlados. No es una validación de sesión corporativa autenticada ni certificación comercial de las ponderaciones.

## Antes y después

| Variable | Antes del fallback | Después |
|---|---:|---:|
| Ventas INVIERNO-2027 MM CLP | 7.296,741672 | 10.082,382474 |
| Costos INVIERNO-2027 MM CLP | 3.110,350589 | 4.250,537094 |
| Ventas residuales del conjunto MM CLP | 13.623,034889 | 9.345,765343 |
| Costo residual del conjunto MM CLP | 5.787,559382 | 4.051,537434 |
| Cierre diciembre MM CLP | 5.502,56 | 4.362,38 |
| Días Financieros enero | 7.522,975128 | 678,448223 |
| Días Financieros febrero | 8.379,682825 | 1.357,021616 |
| Días Financieros diciembre | 636,880488 | 369,472555 |
| Celdas comerciales con referencia elegible | 23/48 | 30/48 |
| Celdas comerciales con cero supuesto tras generar | 25/48 | 18/48 |

Se conservaron exactamente ventas, costos, participaciones y año de referencia de los 23 casos existentes. Los siete casos recuperados usan el mismo mes de 2025 para el conjunto completo de colecciones; no se mezclan filas de 2025 y 2026.

## Siete referencias recuperadas — MM CLP

Cada referencia alternativa usa INVIERNO-2025 para INVIERNO-2027, conservando las demás cohortes mediante la regla temporal existente. Motivo de fallback en estos siete casos: referencia 2026 con ventas netas negativas. Los tooltips muestran año alternativo y motivo.

| Mes | Negocio | Venta INVIERNO-2027 | Venta otras colecciones | Costo INVIERNO-2027 | Costo otras colecciones |
|---|---|---:|---:|---:|---:|
| Enero | BRICK & LIFE | 595,022434 | 249,381603 | 233,678703 | 97,937769 |
| Febrero | MARKETPLACE | 45,572537 | 53,425872 | 21,601383 | 25,323863 |
| Marzo | BRICK & LIFE | 945,796622 | 242,337203 | 357,895273 | 91,701892 |
| Mayo | ECOMMERCE | 531,147752 | 94,546654 | 251,290161 | 44,730762 |
| Mayo | MARKETPLACE | 289,637455 | 56,293754 | 128,888668 | 25,050720 |
| Agosto | BRICK & LIFE | 338,879168 | 676,547350 | 129,098312 | 257,735291 |
| Agosto | MARKETPLACE | 39,584833 | 119,096307 | 17,734005 | 53,355146 |

Ventas recuperadas del residual: 4.277,269545 MM CLP; 2.785,640803 para INVIERNO-2027 y 1.491,628743 para otras colecciones. Costos recuperados para INVIERNO-2027: 1.140,186505 MM CLP. Residual de esos siete conjuntos: cero dentro de tolerancia; no todo se atribuye a INVIERNO-2027.

## Conciliación del conjunto

| Variable MM CLP | V1 efectivo | INVIERNO-2027 | Otras colecciones | Residual |
|---|---:|---:|---:|---:|
| Ventas | 26.753,827613 | 10.082,382474 | 7.325,679796 | 9.345,765343 |
| Costos | 11.575,947502 | 4.250,537094 | 3.273,872974 | 4.051,537434 |
| Ingresos H11 (sin cambios) | 10.077,676168 | 5.561,141686 | 4.516,534482 | 0 |

Las 48 combinaciones negocio/mes verifican ventas y costos: asignaciones conjuntas + residual = importe efectivo V1, antes de redondear. Tolerancia: 0,000001 MM CLP = 1 CLP. Diferencias anuales de punto flotante: ventas -3.637978807091713e-12, costos 3.637978807091713e-12 MM CLP. No hay compensaciones con residuales negativos artificiales.

## Casos que siguen sin referencia elegible

Los siguientes 14 conjuntos carecen de otra composición completa elegible dentro de los años disponibles. No se atribuye ausencia real de actividad; al generar, se mantiene el supuesto explícito de cero de la simulación.

| Mes | Negocio | Motivo |
|---|---|---|
| Enero | MARKETPLACE | 2026/1: referencia no elegible por devoluciones netas negativas; no se recortan ni promedian. Se busca otro año. 2025/1: referencia no elegible por devoluciones netas negativas; no se recortan ni promedian. Se busca otro año. |
| Enero | WHOLESALE | 2026/1: referencia no elegible por devoluciones netas negativas; no se recortan ni promedian. Se busca otro año. 2025/1: referencia no elegible por devoluciones netas negativas; no se recortan ni promedian. Se busca otro año. |
| Febrero | BRICK & LIFE | 2026/2: referencia no elegible por devoluciones netas negativas; no se recortan ni promedian. Se busca otro año. 2025/2: referencia no elegible por devoluciones netas negativas; no se recortan ni promedian. Se busca otro año. |
| Febrero | WHOLESALE | 2026/2: referencia no elegible por devoluciones netas negativas; no se recortan ni promedian. Se busca otro año. 2025/2: referencia no elegible por devoluciones netas negativas; no se recortan ni promedian. Se busca otro año. |
| Marzo | WHOLESALE | 2026/3: referencia no elegible por devoluciones netas negativas; no se recortan ni promedian. Se busca otro año. 2025/3: referencia no elegible por devoluciones netas negativas; no se recortan ni promedian. Se busca otro año. |
| Mayo | WHOLESALE | 2026/5: referencia no elegible por devoluciones netas negativas; no se recortan ni promedian. Se busca otro año. 2025/5: referencia no elegible por devoluciones netas negativas; no se recortan ni promedian. Se busca otro año. |
| Junio | WHOLESALE | 2026/6: referencia no elegible por devoluciones netas negativas; no se recortan ni promedian. Se busca otro año. 2025/6: referencia no elegible por devoluciones netas negativas; no se recortan ni promedian. Se busca otro año. |
| Agosto | WHOLESALE | 2026/8: referencia no elegible por devoluciones netas negativas; no se recortan ni promedian. Se busca otro año. 2025/8: referencia no elegible por devoluciones netas negativas; no se recortan ni promedian. Se busca otro año. |
| Septiembre | WHOLESALE | 2026/9: Período con incidencias de registros repetidos. No se corrigen ni deduplican importes; excluido de la propuesta automática. 2025/9: referencia no elegible por devoluciones netas negativas; no se recortan ni promedian. Se busca otro año. |
| Octubre | BRICK & LIFE | 2026/10: sin filas; se busca otra referencia del mismo mes. 2025/10: referencia no elegible por devoluciones netas negativas; no se recortan ni promedian. Se busca otro año. |
| Octubre | WHOLESALE | 2026/10: sin filas; se busca otra referencia del mismo mes. 2025/10: referencia no elegible por devoluciones netas negativas; no se recortan ni promedian. Se busca otro año. |
| Noviembre | BRICK & LIFE | 2026/11: sin filas; se busca otra referencia del mismo mes. 2025/11: referencia no elegible por devoluciones netas negativas; no se recortan ni promedian. Se busca otro año. |
| Noviembre | MARKETPLACE | 2026/11: sin filas; se busca otra referencia del mismo mes. 2025/11: referencia no elegible por devoluciones netas negativas; no se recortan ni promedian. Se busca otro año. |
| Noviembre | WHOLESALE | 2026/11: sin filas; se busca otra referencia del mismo mes. 2025/11: referencia no elegible por devoluciones netas negativas; no se recortan ni promedian. Se busca otro año. |

Los cuatro negocios de diciembre permanecen excluidos: 2026 no entrega filas y diciembre 2025 está advertido por registros repetidos. Su residual suma 2.260,536705 MM CLP. Los otros 14 conjuntos suman 7.085,228639 MM CLP. Total residual: 9.345,765343 MM CLP (34,9324%). El tratamiento financiero general de devoluciones permanece pendiente.

## Validaciones

- 26/26 pruebas comerciales focalizadas: prioridad 2026, fallback 2025, negativos en ambos años, denominador cero, períodos advertidos, ausencia de filas, integridad, cohortes, residual, ediciones, restauración y cambio de escenario.
- Suite completa: 724 pruebas, 723 aprobadas, 1 omitida (integración BigQuery con escritura), 0 fallidas. No se habilitó esa integración.
- `npm run lint`: aprobado. En este repositorio ejecuta `tsc --noEmit`; no hay una comprobación ESLint independiente.
- `npm run build`: aprobado, Next.js 16.3.4.
- `git diff --check`: aprobado; también pasan los cuatro archivos de este hito, aunque ya estaban sin seguimiento. La revisión adicional detecta un espacio final preexistente en `commercial-distribution.browser.mjs:87`, archivo que no se modificó y cuyo hash permanece idéntico al inicio.
- Edge, respuestas sintéticas: paridad V1/V2 en apertura directa 2027 y recorrido 2026 → 2027; ediciones/restauración, aislamiento, cambio de agregado, bloqueo de lectura y H11.
- Edge, respuestas reales reproducidas: botón Generar habilitado; aceptación compuesta existente; 12 aperturas y 12 cierres en la misma hoja; H1/H2/anual; siete tooltips alternativos; Días Financieros enero/febrero/diciembre; edición de ingreso abril +10 propaga hasta diciembre y restaura; venta recuperada editable/restaurable; regreso entre Colecciones sin nuevas lecturas; agregado protegido; solo GET; sin errores del navegador.
- La fórmula y continuidad se verifican con las salidas del motor existente. Los ajustes efectivos y el redondeo a dos decimales del cierre mantienen el comportamiento original.
- V1, bibliotecas, motor, H11 y apertura H8 idénticos al inicio por hashes. Sin cambios de APIs, límites, tablas, autenticación ni guardado. Sin commits/push.

## Reproducción

```powershell
node --test components/flujo-inventario-genero-tipo-coleccion/commercial-distribution.test.mjs
node --test
npm.cmd run lint
npm.cmd run build
node components/flujo-inventario-genero-tipo-coleccion/commercial-distribution.browser.mjs
node components/flujo-inventario-genero-tipo-coleccion/commercial-distribution.real.browser.mjs <respuestas-reales-reutilizadas.json>
git diff --check
```

La prueba real necesita el archivo externo de respuestas reales y su evidencia previa H12.2; no consulta BigQuery, no escribe archivos ni contiene importes de producción hardcodeados. Los importes esperados del piloto son fixtures de prueba.

---

# Evidencia anterior a Hito 12.4 (conservada)

# Hito 12.2 — demo con composición comercial real

La protección es interna del prototipo: `COMMERCIAL_MAX_BYTES` conserva 100.000.000 bytes por defecto. `V2_COMMERCIAL_COMPOSITION_MAX_BYTES=300000000` habilita exclusivamente la composición comercial V2; valores inválidos o superiores a 300.000.000 vuelven al valor predeterminado. La demo local está configurada en `.env.local` (ignorado por Git); `.env.example` documenta 100.000.000. Reiniciar el servidor al cambiar la variable.

Se conservaron SELECT parametrizados, dry run, maximumBytesBilled, autenticación, calidad, versiones y caché. No se cambiaron V1, el motor, el Hito 11 ni la apertura experimental.

## Lecturas reales ejecutadas

| Año histórico | Estimación | Procesados | Facturados | Grupos | Job |
|---|---:|---:|---:|---:|---|
| 2026 | 179511998 | 154675647 | 155189248 | 261 | fd882a54-4c60-4d9f-9f6d-318f0712ff73 |
| 2025 | 179511998 | 179511998 | 180355072 | 352 | 276b5997-8da7-4ffe-ae58-0da3aa49d10b |

Ambas lecturas sin cache hit. Versión comercial: 2026-11-11T18:09:58.575Z. Los totales financieros V1 y las referencias H11 reutilizan respuestas reales previamente comprobadas: Toolbox 2027_E, plan antecedente 2026 efa17be3-863f-4f06-9d85-db301c1e9557. No hay plan ni ediciones de 2027.

## Resultado anual — MM CLP

| Variable | V1 efectivo | INVIERNO-2027 | Otras colecciones | Residual |
|---|---:|---:|---:|---:|
| Ventas | 26.753,827613 | 7.296,741672 | 5.834,051053 | 13.623,034889 |
| Costos | 11.575,947502 | 3.110,350589 | 2.678,037531 | 5.787,559382 |
| Ingresos H11 | 10.077,676168 | 5.561,141686 | 4.516,534482 | 0 |

Apertura adoptada mediante la acción compuesta existente: 3.051,753497 MM CLP. Cierre diciembre: 5.502,560000 MM CLP. Doce aperturas y doce cierres. Las asignaciones más residual concilian en las 48 combinaciones negocio/mes antes del redondeo, tolerancia 0,000001 MM CLP (1 CLP). Diferencias anuales: ventas -7.275957614183426e-12; costos 4.547473508864641e-12 MM CLP.

## Calidad y supuestos de la simulación

23/48 celdas comerciales estimadas desde la distribución. 25/48 se completan en cero como supuestos explícitos al confirmar Generar planificación anual. Se conserva la política del Hito 9; estos ceros no son observados. La regla conservadora del Hito 12 conserva en residual el negocio/mes cuando hay grupos históricos negativos, duplicaciones advertidas o falta de referencia. No se normalizan ni recortan devoluciones. Diciembre carece de una referencia comercial elegible y sus cuatro negocios quedan en cero supuesto.

| Mes | Negocios con cero supuesto |
|---|---|
| Ene | BRICK & LIFE, MARKETPLACE, WHOLESALE |
| Feb | BRICK & LIFE, MARKETPLACE, WHOLESALE |
| Mar | BRICK & LIFE, WHOLESALE |
| May | ECOMMERCE, MARKETPLACE, WHOLESALE |
| Jun | WHOLESALE |
| Ago | BRICK & LIFE, MARKETPLACE, WHOLESALE |
| Sep | WHOLESALE |
| Oct | BRICK & LIFE, WHOLESALE |
| Nov | BRICK & LIFE, MARKETPLACE, WHOLESALE |
| Dic | BRICK & LIFE, ECOMMERCE, MARKETPLACE, WHOLESALE |

La apertura sigue siendo una hipótesis top-down experimental. La conciliación de ventas/costos no certifica conciliación global de stock ni un presupuesto oficial.

## Hoja mensual calculada con el motor existente — MM CLP

El ajuste mostrado incluye el residual de redondeo del motor original; la política de ajustes ingresada por la generación es cero. La identidad contable se verificó con precisión completa, antes de formatear esta tabla.

| Mes | Venta | Costo | Apertura | Ingresos | Ajuste efectivo | Cierre |
|---|---:|---:|---:|---:|---:|---:|
| Ene | 50,216474 | 24,187106 | 3.051,753497 | 3.037,729128 | 0,004482 | 6.065,300000 |
| Feb | 54,087962 | 27,322910 | 6.065,300000 | 1.155,980661 | 0,002249 | 7.193,960000 |
| Mar | 559,339262 | 251,053275 | 7.193,960000 | 688,704948 | -0,001673 | 7.631,610000 |
| Abr | 2.443,020910 | 1.000,140441 | 7.631,610000 | 571,009663 | 0,000779 | 7.202,480000 |
| May | 1.489,414550 | 551,979241 | 7.202,480000 | 107,717286 | 0,001955 | 6.758,220000 |
| Jun | 1.309,734642 | 634,151362 | 6.758,220000 | 0,000000 | 0,001362 | 6.124,070000 |
| Jul | 730,760111 | 315,472626 | 6.124,070000 | 0,000000 | 0,002626 | 5.808,600000 |
| Ago | 120,001602 | 60,758273 | 5.808,600000 | 0,000000 | -0,001727 | 5.747,840000 |
| Sep | 302,895795 | 124,163408 | 5.747,840000 | 0,000000 | 0,003408 | 5.623,680000 |
| Oct | 175,417028 | 90,533757 | 5.623,680000 | 0,000000 | 0,003757 | 5.533,150000 |
| Nov | 61,853336 | 30,588188 | 5.533,150000 | 0,000000 | -0,001812 | 5.502,560000 |
| Dic | 0,000000 | 0,000000 | 5.502,560000 | 0,000000 | 0,000000 | 5.502,560000 |

## Conciliación real por negocio y mes — MM CLP

| Mes | Negocio | Venta V1 | Costo V1 | Venta INVIERNO-2027 | Costo INVIERNO-2027 | Otras ventas | Otros costos | Residual venta | Residual costo | Estado de la referencia |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| Ene | BRICK & LIFE | 844,404037 | 331,616471 | 0,000000 | 0,000000 | 0,000000 | 0,000000 | 844,404037 | 331,616471 | residual; 2026 |
| Ene | ECOMMERCE | 139,296878 | 67,093290 | 50,216474 | 24,187106 | 89,080405 | 42,906183 | 0,000000 | 0,000000 | distributed; 2026 |
| Ene | MARKETPLACE | 104,703903 | 45,755606 | 0,000000 | 0,000000 | 0,000000 | 0,000000 | 104,703903 | 45,755606 | residual; 2026 |
| Ene | WHOLESALE | 679,044308 | 298,837124 | 0,000000 | 0,000000 | 0,000000 | 0,000000 | 679,044308 | 298,837124 | residual; 2026 |
| Feb | BRICK & LIFE | 960,926602 | 372,980652 | 0,000000 | 0,000000 | 0,000000 | 0,000000 | 960,926602 | 372,980652 | residual; 2026 |
| Feb | ECOMMERCE | 184,399975 | 93,150929 | 54,087962 | 27,322910 | 130,312013 | 65,828019 | 0,000000 | 0,000000 | distributed; 2026 |
| Feb | MARKETPLACE | 98,998409 | 46,925246 | 0,000000 | 0,000000 | 0,000000 | 0,000000 | 98,998409 | 46,925246 | residual; 2026 |
| Feb | WHOLESALE | 484,398679 | 212,558399 | 0,000000 | 0,000000 | 0,000000 | 0,000000 | 484,398679 | 212,558399 | residual; 2026 |
| Mar | BRICK & LIFE | 1.188,133825 | 449,597165 | 0,000000 | 0,000000 | 0,000000 | 0,000000 | 1.188,133825 | 449,597165 | residual; 2026 |
| Mar | ECOMMERCE | 359,356891 | 167,190057 | 256,352081 | 119,267280 | 103,004810 | 47,922777 | 0,000000 | 0,000000 | distributed; 2026 |
| Mar | MARKETPLACE | 347,757646 | 151,259163 | 302,987182 | 131,785995 | 44,770464 | 19,473168 | 0,000000 | 0,000000 | distributed; 2026 |
| Mar | WHOLESALE | 533,774121 | 233,266898 | 0,000000 | 0,000000 | 0,000000 | 0,000000 | 533,774121 | 233,266898 | residual; 2026 |
| Abr | BRICK & LIFE | 1.301,652941 | 485,068133 | 1.253,841446 | 467,250916 | 47,811495 | 17,817217 | 0,000000 | 0,000000 | distributed; 2026 |
| Abr | ECOMMERCE | 327,137420 | 148,737034 | 263,957491 | 120,011505 | 63,179930 | 28,725529 | 0,000000 | 0,000000 | distributed; 2026 |
| Abr | MARKETPLACE | 288,329571 | 122,251738 | 246,283589 | 104,424242 | 42,045982 | 17,827496 | 0,000000 | 0,000000 | distributed; 2026 |
| Abr | WHOLESALE | 699,400618 | 317,750134 | 678,938385 | 308,453778 | 20,462233 | 9,296356 | 0,000000 | 0,000000 | distributed; 2026 |
| May | BRICK & LIFE | 1.527,849704 | 566,223366 | 1.489,414550 | 551,979241 | 38,435154 | 14,244125 | 0,000000 | 0,000000 | distributed; 2026 |
| May | ECOMMERCE | 625,694406 | 296,020923 | 0,000000 | 0,000000 | 0,000000 | 0,000000 | 625,694406 | 296,020923 | residual; 2026 |
| May | MARKETPLACE | 345,931209 | 153,939388 | 0,000000 | 0,000000 | 0,000000 | 0,000000 | 345,931209 | 153,939388 | residual; 2026 |
| May | WHOLESALE | 423,972125 | 193,874780 | 0,000000 | 0,000000 | 0,000000 | 0,000000 | 423,972125 | 193,874780 | residual; 2026 |
| Jun | BRICK & LIFE | 1.288,554164 | 497,759321 | 485,969045 | 187,726390 | 802,585119 | 310,032930 | 0,000000 | 0,000000 | distributed; 2026 |
| Jun | ECOMMERCE | 1.532,848914 | 845,763052 | 523,507057 | 288,849686 | 1.009,341856 | 556,913367 | 0,000000 | 0,000000 | distributed; 2026 |
| Jun | MARKETPLACE | 629,551708 | 330,387908 | 300,258539 | 157,575286 | 329,293169 | 172,812622 | 0,000000 | 0,000000 | distributed; 2026 |
| Jun | WHOLESALE | 485,922102 | 220,604086 | 0,000000 | 0,000000 | 0,000000 | 0,000000 | 485,922102 | 220,604086 | residual; 2026 |
| Jul | BRICK & LIFE | 1.143,711567 | 453,110301 | 456,744104 | 180,950743 | 686,967463 | 272,159557 | 0,000000 | 0,000000 | distributed; 2026 |
| Jul | ECOMMERCE | 286,728427 | 136,950562 | 167,247229 | 79,882565 | 119,481197 | 57,067998 | 0,000000 | 0,000000 | distributed; 2026 |
| Jul | MARKETPLACE | 110,980663 | 61,483287 | 69,346412 | 38,417912 | 41,634250 | 23,065375 | 0,000000 | 0,000000 | distributed; 2026 |
| Jul | WHOLESALE | 446,294736 | 193,454582 | 37,422365 | 16,221406 | 408,872371 | 177,233176 | 0,000000 | 0,000000 | distributed; 2026 |
| Ago | BRICK & LIFE | 1.015,426519 | 386,833604 | 0,000000 | 0,000000 | 0,000000 | 0,000000 | 1.015,426519 | 386,833604 | residual; 2026 |
| Ago | ECOMMERCE | 215,333060 | 109,025753 | 120,001602 | 60,758273 | 95,331458 | 48,267479 | 0,000000 | 0,000000 | distributed; 2026 |
| Ago | MARKETPLACE | 158,681140 | 71,089151 | 0,000000 | 0,000000 | 0,000000 | 0,000000 | 158,681140 | 71,089151 | residual; 2026 |
| Ago | WHOLESALE | 443,965667 | 201,710854 | 0,000000 | 0,000000 | 0,000000 | 0,000000 | 443,965667 | 201,710854 | residual; 2026 |
| Sep | BRICK & LIFE | 898,933105 | 342,611670 | 194,624070 | 74,177353 | 704,309034 | 268,434318 | 0,000000 | 0,000000 | distributed; 2025 |
| Sep | ECOMMERCE | 172,090936 | 82,792501 | 80,265567 | 38,615555 | 91,825370 | 44,176946 | 0,000000 | 0,000000 | distributed; 2025 |
| Sep | MARKETPLACE | 94,144237 | 38,222560 | 28,006158 | 11,370500 | 66,138080 | 26,852060 | 0,000000 | 0,000000 | distributed; 2025 |
| Sep | WHOLESALE | 379,556759 | 173,281219 | 0,000000 | 0,000000 | 0,000000 | 0,000000 | 379,556759 | 173,281219 | residual; 2025 |
| Oct | BRICK & LIFE | 913,905772 | 358,220459 | 0,000000 | 0,000000 | 0,000000 | 0,000000 | 913,905772 | 358,220459 | residual; 2025 |
| Oct | ECOMMERCE | 478,588437 | 247,968748 | 141,542500 | 73,336742 | 337,045936 | 174,632006 | 0,000000 | 0,000000 | distributed; 2025 |
| Oct | MARKETPLACE | 365,928282 | 185,770096 | 33,874528 | 17,197015 | 332,053755 | 168,573081 | 0,000000 | 0,000000 | distributed; 2025 |
| Oct | WHOLESALE | 368,883160 | 173,676869 | 0,000000 | 0,000000 | 0,000000 | 0,000000 | 368,883160 | 173,676869 | residual; 2025 |
| Nov | BRICK & LIFE | 902,159487 | 366,781194 | 0,000000 | 0,000000 | 0,000000 | 0,000000 | 902,159487 | 366,781194 | residual; 2025 |
| Nov | ECOMMERCE | 291,922845 | 144,363934 | 61,853336 | 30,588188 | 230,069509 | 113,775746 | 0,000000 | 0,000000 | distributed; 2025 |
| Nov | MARKETPLACE | 191,527369 | 105,340053 | 0,000000 | 0,000000 | 0,000000 | 0,000000 | 191,527369 | 105,340053 | residual; 2025 |
| Nov | WHOLESALE | 212,488584 | 98,748100 | 0,000000 | 0,000000 | 0,000000 | 0,000000 | 212,488584 | 98,748100 | residual; 2025 |
| Dic | BRICK & LIFE | 1.538,825776 | 646,717387 | 0,000000 | 0,000000 | 0,000000 | 0,000000 | 1.538,825776 | 646,717387 | residual; sin año |
| Dic | ECOMMERCE | 338,107433 | 169,237273 | 0,000000 | 0,000000 | 0,000000 | 0,000000 | 338,107433 | 169,237273 | residual; sin año |
| Dic | MARKETPLACE | 266,801465 | 128,331505 | 0,000000 | 0,000000 | 0,000000 | 0,000000 | 266,801465 | 128,331505 | residual; sin año |
| Dic | WHOLESALE | 116,802031 | 51,614979 | 0,000000 | 0,000000 | 0,000000 | 0,000000 | 116,802031 | 51,614979 | residual; sin año |

En la tabla de conciliación, asignado cero en un período residual representa falta de asignación, no ausencia observada de ventas. Los valores de la hoja se completan solo tras la aceptación de las hipótesis.

## Validaciones

714 pruebas aprobadas, una omitida (integración BigQuery con escrituras), ninguna fallida. TypeScript, lint y build aprobados. Navegador Edge con componentes reales y respuestas comerciales recién leídas: Generar planificación anual habilitado, adopción de apertura, doce cierres en la misma hoja, H1/H2/anual, edición y restauración de abril, retorno al agregado y caché por escenario. Solo GET; sin errores de navegador. La navegación/metadatos del arnés son controlados: no es una sesión corporativa autenticada en vivo.

---

# Historial del Hito 12 antes de autorizar la demo

El diagnóstico bloqueado y la evidencia sintética siguientes se conservan como antecedente; el estado vigente es el resultado real del Hito 12.2 anterior.

# Hito 12 — evidencia financiera

La nueva composición BigQuery está bloqueada: dry run 179.511.998 bytes por año, máximo 100.000.000. No se ejecutaron las lecturas de datos ni se aumentó el límite.

Los totales V1 y la comparación anterior reutilizan lectores reales de los hitos previos; no son una validación corporativa en vivo. La distribución nueva del piloto queda sin comprobar. Ningún importe residual es una predicción de venta cero.

## Piloto real: comparación anual (MM CLP)

| Concepto | V1 | V2 anterior | V2 nueva | Otras asignadas | Residual nuevo | Estado |
|---|---:|---:|---|---|---:|---|
| Ventas | 26.753,83 | 13.000,40 | No estimable | Sin asignación | 26.753,83 | Bloqueo 100 MB |
| BRICK & LIFE | 13.524,48 | 6.933,68 | No estimable | Sin asignación | 13.524,48 | Bloqueo 100 MB |
| ECOMMERCE | 4.951,51 | 2.373,52 | No estimable | Sin asignación | 4.951,51 | Bloqueo 100 MB |
| MARKETPLACE | 3.003,34 | 1.473,43 | No estimable | Sin asignación | 3.003,34 | Bloqueo 100 MB |
| WHOLESALE | 5.274,50 | 2.219,77 | No estimable | Sin asignación | 5.274,50 | Bloqueo 100 MB |
| Costos | 11.575,95 | 5.501,17 | No estimable | Sin asignación | 11.575,95 | Bloqueo 100 MB |
| Ingresos H11 | 10.077,68 | 5.561,14 | 5.561,14 | 4.516,53 | 0,00 | H11 intacto |
| Apertura enero | 4.972,26 | 3.051,75 | Se conserva si está aceptada | No certificado | No certificado | Distribución experimental H8 |
| Cierre diciembre | 3.473,98 | 3.111,73 | Pendiente | No certificado | No certificado | No se certifica conciliación de stock |

## Piloto: controles de negocio y mes con fuente insuficiente

Cada fila conserva el total efectivo V1 en residual; no significa que la Colección tenga ventas o costo cero. Se muestra asignado cero únicamente como estado del reparto no realizado.

| Mes | Negocio | Venta V1 | Costo V1 | Venta asignada | Costo asignado | Residual venta | Residual costo |
|---|---|---:|---:|---:|---:|---:|---:|
| Ene | BRICK & LIFE | 844,40 | 331,62 | 0,00 | 0,00 | 844,40 | 331,62 |
| Ene | ECOMMERCE | 139,30 | 67,09 | 0,00 | 0,00 | 139,30 | 67,09 |
| Ene | MARKETPLACE | 104,70 | 45,76 | 0,00 | 0,00 | 104,70 | 45,76 |
| Ene | WHOLESALE | 679,04 | 298,84 | 0,00 | 0,00 | 679,04 | 298,84 |
| Feb | BRICK & LIFE | 960,93 | 372,98 | 0,00 | 0,00 | 960,93 | 372,98 |
| Feb | ECOMMERCE | 184,40 | 93,15 | 0,00 | 0,00 | 184,40 | 93,15 |
| Feb | MARKETPLACE | 99,00 | 46,93 | 0,00 | 0,00 | 99,00 | 46,93 |
| Feb | WHOLESALE | 484,40 | 212,56 | 0,00 | 0,00 | 484,40 | 212,56 |
| Mar | BRICK & LIFE | 1.188,13 | 449,60 | 0,00 | 0,00 | 1.188,13 | 449,60 |
| Mar | ECOMMERCE | 359,36 | 167,19 | 0,00 | 0,00 | 359,36 | 167,19 |
| Mar | MARKETPLACE | 347,76 | 151,26 | 0,00 | 0,00 | 347,76 | 151,26 |
| Mar | WHOLESALE | 533,77 | 233,27 | 0,00 | 0,00 | 533,77 | 233,27 |
| Abr | BRICK & LIFE | 1.301,65 | 485,07 | 0,00 | 0,00 | 1.301,65 | 485,07 |
| Abr | ECOMMERCE | 327,14 | 148,74 | 0,00 | 0,00 | 327,14 | 148,74 |
| Abr | MARKETPLACE | 288,33 | 122,25 | 0,00 | 0,00 | 288,33 | 122,25 |
| Abr | WHOLESALE | 699,40 | 317,75 | 0,00 | 0,00 | 699,40 | 317,75 |
| May | BRICK & LIFE | 1.527,85 | 566,22 | 0,00 | 0,00 | 1.527,85 | 566,22 |
| May | ECOMMERCE | 625,69 | 296,02 | 0,00 | 0,00 | 625,69 | 296,02 |
| May | MARKETPLACE | 345,93 | 153,94 | 0,00 | 0,00 | 345,93 | 153,94 |
| May | WHOLESALE | 423,97 | 193,87 | 0,00 | 0,00 | 423,97 | 193,87 |
| Jun | BRICK & LIFE | 1.288,55 | 497,76 | 0,00 | 0,00 | 1.288,55 | 497,76 |
| Jun | ECOMMERCE | 1.532,85 | 845,76 | 0,00 | 0,00 | 1.532,85 | 845,76 |
| Jun | MARKETPLACE | 629,55 | 330,39 | 0,00 | 0,00 | 629,55 | 330,39 |
| Jun | WHOLESALE | 485,92 | 220,60 | 0,00 | 0,00 | 485,92 | 220,60 |
| Jul | BRICK & LIFE | 1.143,71 | 453,11 | 0,00 | 0,00 | 1.143,71 | 453,11 |
| Jul | ECOMMERCE | 286,73 | 136,95 | 0,00 | 0,00 | 286,73 | 136,95 |
| Jul | MARKETPLACE | 110,98 | 61,48 | 0,00 | 0,00 | 110,98 | 61,48 |
| Jul | WHOLESALE | 446,29 | 193,45 | 0,00 | 0,00 | 446,29 | 193,45 |
| Ago | BRICK & LIFE | 1.015,43 | 386,83 | 0,00 | 0,00 | 1.015,43 | 386,83 |
| Ago | ECOMMERCE | 215,33 | 109,03 | 0,00 | 0,00 | 215,33 | 109,03 |
| Ago | MARKETPLACE | 158,68 | 71,09 | 0,00 | 0,00 | 158,68 | 71,09 |
| Ago | WHOLESALE | 443,97 | 201,71 | 0,00 | 0,00 | 443,97 | 201,71 |
| Sep | BRICK & LIFE | 898,93 | 342,61 | 0,00 | 0,00 | 898,93 | 342,61 |
| Sep | ECOMMERCE | 172,09 | 82,79 | 0,00 | 0,00 | 172,09 | 82,79 |
| Sep | MARKETPLACE | 94,14 | 38,22 | 0,00 | 0,00 | 94,14 | 38,22 |
| Sep | WHOLESALE | 379,56 | 173,28 | 0,00 | 0,00 | 379,56 | 173,28 |
| Oct | BRICK & LIFE | 913,91 | 358,22 | 0,00 | 0,00 | 913,91 | 358,22 |
| Oct | ECOMMERCE | 478,59 | 247,97 | 0,00 | 0,00 | 478,59 | 247,97 |
| Oct | MARKETPLACE | 365,93 | 185,77 | 0,00 | 0,00 | 365,93 | 185,77 |
| Oct | WHOLESALE | 368,88 | 173,68 | 0,00 | 0,00 | 368,88 | 173,68 |
| Nov | BRICK & LIFE | 902,16 | 366,78 | 0,00 | 0,00 | 902,16 | 366,78 |
| Nov | ECOMMERCE | 291,92 | 144,36 | 0,00 | 0,00 | 291,92 | 144,36 |
| Nov | MARKETPLACE | 191,53 | 105,34 | 0,00 | 0,00 | 191,53 | 105,34 |
| Nov | WHOLESALE | 212,49 | 98,75 | 0,00 | 0,00 | 212,49 | 98,75 |
| Dic | BRICK & LIFE | 1.538,83 | 646,72 | 0,00 | 0,00 | 1.538,83 | 646,72 |
| Dic | ECOMMERCE | 338,11 | 169,24 | 0,00 | 0,00 | 338,11 | 169,24 |
| Dic | MARKETPLACE | 266,80 | 128,33 | 0,00 | 0,00 | 266,80 | 128,33 |
| Dic | WHOLESALE | 116,80 | 51,61 | 0,00 | 0,00 | 116,80 | 51,61 |

## Prueba controlada: reparto conjunto por negocio y mes

TODAS las ponderaciones e importes de esta sección son sintéticos. No se utilizan en producción. Se comprobaron en la hoja real de V2 mediante navegador.

| Mes | Negocio | Venta V1 | Costo V1 | Venta INVIERNO-2027 | Costo INVIERNO-2027 | Otras ventas | Otros costos | Residual venta/costo |
|---|---|---:|---:|---:|---:|---:|---:|---|
| Ene | BRICK & LIFE | 10,10 | 4,55 | 6,06 | 2,73 | 4,04 | 1,82 | 0,00 / 0,00 |
| Ene | ECOMMERCE | 20,20 | 9,09 | 12,12 | 5,45 | 8,08 | 3,64 | 0,00 / 0,00 |
| Ene | MARKETPLACE | 30,30 | 13,64 | 18,18 | 8,18 | 12,12 | 5,45 | 0,00 / 0,00 |
| Ene | WHOLESALE | 40,40 | 18,18 | 24,24 | 10,91 | 16,16 | 7,27 | 0,00 / 0,00 |
| Feb | BRICK & LIFE | 10,20 | 4,59 | 6,12 | 2,75 | 4,08 | 1,84 | 0,00 / 0,00 |
| Feb | ECOMMERCE | 20,40 | 9,18 | 12,24 | 5,51 | 8,16 | 3,67 | 0,00 / 0,00 |
| Feb | MARKETPLACE | 30,60 | 13,77 | 18,36 | 8,26 | 12,24 | 5,51 | 0,00 / 0,00 |
| Feb | WHOLESALE | 40,80 | 18,36 | 24,48 | 11,02 | 16,32 | 7,34 | 0,00 / 0,00 |
| Mar | BRICK & LIFE | 10,30 | 4,64 | 6,18 | 2,78 | 4,12 | 1,85 | 0,00 / 0,00 |
| Mar | ECOMMERCE | 20,60 | 9,27 | 12,36 | 5,56 | 8,24 | 3,71 | 0,00 / 0,00 |
| Mar | MARKETPLACE | 30,90 | 13,91 | 18,54 | 8,34 | 12,36 | 5,56 | 0,00 / 0,00 |
| Mar | WHOLESALE | 41,20 | 18,54 | 24,72 | 11,12 | 16,48 | 7,42 | 0,00 / 0,00 |
| Abr | BRICK & LIFE | 10,40 | 4,68 | 6,24 | 2,81 | 4,16 | 1,87 | 0,00 / 0,00 |
| Abr | ECOMMERCE | 20,80 | 9,36 | 12,48 | 5,62 | 8,32 | 3,74 | 0,00 / 0,00 |
| Abr | MARKETPLACE | 31,20 | 14,04 | 18,72 | 8,42 | 12,48 | 5,62 | 0,00 / 0,00 |
| Abr | WHOLESALE | 41,60 | 18,72 | 24,96 | 11,23 | 16,64 | 7,49 | 0,00 / 0,00 |
| May | BRICK & LIFE | 10,50 | 4,73 | 6,30 | 2,84 | 4,20 | 1,89 | 0,00 / 0,00 |
| May | ECOMMERCE | 21,00 | 9,45 | 12,60 | 5,67 | 8,40 | 3,78 | 0,00 / 0,00 |
| May | MARKETPLACE | 31,50 | 14,18 | 18,90 | 8,51 | 12,60 | 5,67 | 0,00 / 0,00 |
| May | WHOLESALE | 42,00 | 18,90 | 25,20 | 11,34 | 16,80 | 7,56 | 0,00 / 0,00 |
| Jun | BRICK & LIFE | 10,60 | 4,77 | 6,36 | 2,86 | 4,24 | 1,91 | 0,00 / 0,00 |
| Jun | ECOMMERCE | 21,20 | 9,54 | 12,72 | 5,72 | 8,48 | 3,82 | 0,00 / 0,00 |
| Jun | MARKETPLACE | 31,80 | 14,31 | 19,08 | 8,59 | 12,72 | 5,72 | 0,00 / 0,00 |
| Jun | WHOLESALE | 42,40 | 19,08 | 25,44 | 11,45 | 16,96 | 7,63 | 0,00 / 0,00 |
| Jul | BRICK & LIFE | 10,70 | 4,81 | 6,42 | 2,89 | 4,28 | 1,93 | 0,00 / 0,00 |
| Jul | ECOMMERCE | 21,40 | 9,63 | 12,84 | 5,78 | 8,56 | 3,85 | 0,00 / 0,00 |
| Jul | MARKETPLACE | 32,10 | 14,45 | 19,26 | 8,67 | 12,84 | 5,78 | 0,00 / 0,00 |
| Jul | WHOLESALE | 42,80 | 19,26 | 25,68 | 11,56 | 17,12 | 7,70 | 0,00 / 0,00 |
| Ago | BRICK & LIFE | 10,80 | 4,86 | 6,48 | 2,92 | 4,32 | 1,94 | 0,00 / 0,00 |
| Ago | ECOMMERCE | 21,60 | 9,72 | 12,96 | 5,83 | 8,64 | 3,89 | 0,00 / 0,00 |
| Ago | MARKETPLACE | 32,40 | 14,58 | 19,44 | 8,75 | 12,96 | 5,83 | 0,00 / 0,00 |
| Ago | WHOLESALE | 43,20 | 19,44 | 25,92 | 11,66 | 17,28 | 7,78 | 0,00 / 0,00 |
| Sep | BRICK & LIFE | 10,90 | 4,91 | 6,54 | 2,94 | 4,36 | 1,96 | 0,00 / 0,00 |
| Sep | ECOMMERCE | 21,80 | 9,81 | 13,08 | 5,89 | 8,72 | 3,92 | 0,00 / 0,00 |
| Sep | MARKETPLACE | 32,70 | 14,72 | 19,62 | 8,83 | 13,08 | 5,89 | 0,00 / 0,00 |
| Sep | WHOLESALE | 43,60 | 19,62 | 26,16 | 11,77 | 17,44 | 7,85 | 0,00 / 0,00 |
| Oct | BRICK & LIFE | 11,00 | 4,95 | 6,60 | 2,97 | 4,40 | 1,98 | 0,00 / 0,00 |
| Oct | ECOMMERCE | 22,00 | 9,90 | 13,20 | 5,94 | 8,80 | 3,96 | 0,00 / 0,00 |
| Oct | MARKETPLACE | 33,00 | 14,85 | 19,80 | 8,91 | 13,20 | 5,94 | 0,00 / 0,00 |
| Oct | WHOLESALE | 44,00 | 19,80 | 26,40 | 11,88 | 17,60 | 7,92 | 0,00 / 0,00 |
| Nov | BRICK & LIFE | 11,10 | 5,00 | 6,66 | 3,00 | 4,44 | 2,00 | 0,00 / 0,00 |
| Nov | ECOMMERCE | 22,20 | 9,99 | 13,32 | 5,99 | 8,88 | 4,00 | 0,00 / 0,00 |
| Nov | MARKETPLACE | 33,30 | 14,99 | 19,98 | 8,99 | 13,32 | 5,99 | 0,00 / 0,00 |
| Nov | WHOLESALE | 44,40 | 19,98 | 26,64 | 11,99 | 17,76 | 7,99 | 0,00 / 0,00 |
| Dic | BRICK & LIFE | 11,20 | 5,04 | 6,72 | 3,02 | 4,48 | 2,02 | 0,00 / 0,00 |
| Dic | ECOMMERCE | 22,40 | 10,08 | 13,44 | 6,05 | 8,96 | 4,03 | 0,00 / 0,00 |
| Dic | MARKETPLACE | 33,60 | 15,12 | 20,16 | 9,07 | 13,44 | 6,05 | 0,00 / 0,00 |
| Dic | WHOLESALE | 44,80 | 20,16 | 26,88 | 12,10 | 17,92 | 8,06 | 0,00 / 0,00 |

Navegador controlado: 12 aperturas y 12 cierres; apertura 300,00, cierre diciembre 314,94. Edición de abril arrastra a diciembre; restauración recupera la base; una venta manual conserva prioridad y muestra discrepancia global. Paridad V1/V2 agregada comprobada en 2026, apertura directa de 2027 y 2026→2027. H1/H2/anual conservan las reglas originales.
