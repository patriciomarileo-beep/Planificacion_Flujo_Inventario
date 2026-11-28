# H4.3A.2 — Distribución comercial mensual sin Colección

## Alcance

Solo V2/2026, niveles Género y Género/Tipo. Una composición conjunta por
Marca/Clase y par de revisiones de fuentes; las vistas se obtienen por suma.
No se ejecuta H4.1 ni se calcula inventario futuro. No cambia el motor H4.2,
V1, 2027, Colección, navegación, ediciones ni la selección de H4.3A.1.

## Lectura y compatibilidad

El lector observado ya extrae 2024–2026 mediante SEGMENT_READS. Su respuesta
añade commercialReference: los registros de 2024/2025 y los controles de
población de extracción ya calculados. No cambia SQL ni ejecuta consultas
adicionales. El inventario continúa recibiendo exactamente sus mismos insumos.
Un contrato anterior sin commercialReference no se sustituye con fixtures:
deja la estimación comercial no disponible.

El adaptador exige Marca/Clase/2026, tabla y versión comercial idénticas a
la reconstrucción activa, alcance completo de extracción y control passed
para el año/mes histórico. H4.3A.1 decide la pareja comercial: REAL utilizable,
FR utilizable o pendiente. La caché se identifica por contexto, revisión
conjunta, corte comercial, contrato y revisión/ejecuciones Toolbox, nunca por
una selección individual de Género/Tipo. La navegación reutiliza el resultado.

Son tablas distintas: no se exige igualdad entre el timestamp del ERP y el
de Toolbox. Se conserva la pareja explícita de revisiones verificadas; no
se suman importes históricos ERP a los totales Toolbox.

## Composición

Para cada mes se agregan todas las Colecciones por Género/Tipo y se calculan
por separado:
- participación de venta = venta neta histórica del GT / venta histórica total;
- participación de costo = costo histórico del GT / costo histórico total.

Se prefiere 2025. Si 2024 contiene un segmento con peso positivo que falta
en 2025, se utiliza la composición COMPLETA de 2024. También se busca respaldo
cuando la composición preferente no es elegible. No se añaden porcentajes
aislados ni se mezclan denominadores. Se mantienen las exclusiones de calidad
existentes, incluida diciembre de 2025. No se recortan grupos negativos ni
se eliminan sus devoluciones: una composición con netos de grupo negativos
es rechazada en conjunto. No se impone un margen común.

Las dos distribuciones utilizan Hamilton determinista, con desempate por
identidad GT y los helpers monetarios existentes. Quantum: 0,000000001 MM CLP.
Se conserva exactamente cada agregado a ese quantum y se expone cualquier
diferencia de conversión de FLOAT64. No se redondea según los decimales de
visualización ni se aplica dos veces la participación.

## Cobertura parcial: límite importante

Una composición histórica exhaustiva no garantiza representatividad de TODOS
los grupos actuales. Los grupos sin evidencia mensual siguen con valor y
participación null; no se convierten en ceros observados ni en ceros estimados.

Los importes asignados conservan el presupuesto dentro de la composición
histórica elegible. Esto es una estimación CONDICIONAL: no certifica el reparto
del universo actual. El estado global es partial si hay grupos sin referencia.
Se conservan los importes no asignados explícitos: si ninguna composición es
utilizable, el agregado íntegro queda sin asignar. Si la composición es utilizable,
los asignados suman el agregado, pero los grupos desconocidos siguen sin previsión;
un residual monetario cero no resuelve esa falta de representatividad.

MUJER suma los Tipos con importe asignado y muestra “Subtotal parcial” cuando
otros Tipos siguen sin referencia. H2/anual mantienen esa advertencia; no son
totales comerciales completos. BOTIN y BOTA tienen referencias propias.
No se declara completada la planificación financiera ni validada su disponibilidad.

## Meses observados y presentación

Cualquier movimiento GT publicado en un mes, o su presencia en la reconstrucción
observada, impide reemplazarlo por una distribución agregada. No existe un mes
de corte fijo. Un detalle parcial posterior tampoco se completa silenciosamente.

La conexión se realiza DESPUÉS del adaptador observado. Enero–septiembre del
corte de prueba conserva valores y procedencias, incluidos stock, ingresos,
ajustes y Días Financieros. Las proyecciones nuevas no se envían a la fórmula
YTD ni al motor de inventario. Octubre–diciembre conservan vacías las cinco
filas financieras futuras. Variación requiere una referencia comparable aprobada
y permanece sin conexión en estos niveles. Por negocio muestra solo su histórico
existente y explica que no hay reparto futuro GT/Negocio conciliado.

## Evidencia y pruebas

La captura comercial/inventario es del 24-11-2026, 09:39 Santiago;
versión ERP 2026-11-11T18:09:58.575Z. La selección Toolbox utiliza la captura
verificada del mismo día, 11:02 Santiago, ejecución 2026-11-24 y revisión
d034e7bcce366d3cd1b02dfada54cc884937f09739c0a2db6ee82c2f40cf66e8.
No se efectuaron nuevas consultas BigQuery para este hito.

En ese corte los tres meses utilizan composición 2024:
- octubre: 2025 tiene un neto de grupo negativo;
- noviembre: 2025 no contiene todos los segmentos con evidencia mensual de 2024;
- diciembre: 2025 sigue excluido por la validación de calidad vigente.

MUJER/GUILLERMINA no tiene referencia en los tres meses; MUJER/SLIP ON tampoco
en octubre/noviembre. Además quedan sin referencia NINA/ZAPATILLA, NINO/BOTIN,
NINO/ZAPATILLA, UNISEX/BOTA y UNISEX/ZAPATO. Se mantienen explícitos en el universo.

Los fixtures y capturas solo los importan las pruebas. La aplicación obtiene
los históricos del lector existente y el agregado de H4.3A.1.

Validación: 1.128 pruebas aprobadas, 1 omitida (escrituras BigQuery), 0 fallos;
TypeScript/lint y diff check aprobados. Siete comprobaciones de navegador:
general 2026, conservación observada/financiera de MUJER, BOTIN/navegación/caché,
BOTA, detalle histórico Por negocio, 2027 y Colección. Escritorio y móvil.

## Archivos del hito

- observed-reader.ts y observed-reader.test.mjs en app/api/flujo-inventario-gtc/history/.
- observed-inventory-planning.ts: extensión opcional del contrato, sin cambiar el motor.
- intermediate-commercial-distribution.ts: composición, asignación, caché y selección.
- intermediate-commercial-presentation.ts: conexión y totales con cobertura explícita.
- use-intermediate-commercial.ts: lectura existente H4.3A.1 y caché conjunta.
- intermediate-planning-rows.ts e intermediate-planning-sheet.tsx: integración visual.
- intermediate-commercial-distribution.test.mjs y commercial-monthly-gt.fixture.json.
- intermediate-commercial.browser.mjs y este documento.

Para H4.3B falta integrar apertura/ingresos/ajustes futuros compatibles, resolver
la cobertura desconocida y aplicar H4.1 únicamente a salidas no observadas,
informando faltantes y sin inventar inventario. El reparto comercial de este
hito no ha sido validado contra disponibilidad futura.
