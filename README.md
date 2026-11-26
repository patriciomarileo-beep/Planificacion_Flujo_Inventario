# Plan_flujo_financiero

Aplicacion web para visualizar un resumen ejecutivo del flujo financiero de inventario desde BigQuery.

## Organizacion por menu

La misma separacion por menu se aplica a las vistas, servicios, API, tipos, scripts y SQL:

| Carpeta | Organizacion |
| --- | --- |
| `components/menus/` | `flujo-inventario/`, `usuarios-y-permisos/` y `resumen-ejecutivo/`. Flujo Inventario incluye `planificacion/`, `reporteria/`, `diccionario/` y `compartido/`. |
| `lib/menus/` | Servicios y modelos de cada menu. Flujo Inventario separa `planificacion/`, `reporteria/` y `compartido/`. |
| `app/api/` | Grupos `(flujo-inventario)/`, `(usuarios-y-permisos)/`, `(resumen-ejecutivo)/` y `(compartido)/`. Los parentesis agrupan archivos sin agregarse a las URL. |
| `types/menus/` | Tipos del Resumen ejecutivo y su API de proyecciones. Los tipos de los demas menus viven junto a sus modelos en `lib/menus/`. |
| `scripts/menus/flujo-inventario/planificacion/` | Preparacion de la tabla de planes anuales. |
| `sql/menus/usuarios-y-permisos/` | Preparacion de la tabla de roles y marcas. |

El codigo usado por varios menus esta en `lib/compartido/`, `components/compartido/` y `app/(compartido)/`. Los scripts generales de despliegue estan en `scripts/compartido/`; los recursos visuales comunes estan en `public/compartido/`. `deploy/` contiene infraestructura de toda la aplicacion. Las pruebas permanecen junto al codigo que verifican.

Consulta el [mapa de archivos por menu](components/menus/README.md) para ubicar los archivos principales. `app/layout.tsx`, los iconos de la aplicacion y los archivos de configuracion de la raiz conservan su ubicacion como elementos globales del proyecto.

### Limpieza de codigo sin uso

Se retiraron los modelos antiguos `brand-history-references.ts`, `brand-plan-model.ts` y `projected-financial-days.ts`, junto con sus tres pruebas exclusivas. Ninguna vista o servicio vigente los utilizaba. La validacion de filtros de la API que estaba en una de esas pruebas se conserva junto al lector de `inventory-brand-plan`.

Tambien se retiro el modo de pantalla `projection` de Flujo Inventario, que no era abierto por ningun menu, y sus componentes exclusivos `flow-chart.tsx`, `scenario-month-table.tsx` y `summary-kpis.tsx`. El controlador mantiene las vistas activas de Planificacion y Reporteria y el mismo motor de calculo. `demo-data.ts` se conserva porque define los tipos mensuales y los nombres de meses utilizados por las vistas.

La limpieza conserva el desarrollo de Resumen ejecutivo, sus tipos y API (incluida `/api/proyecciones`), las pruebas de los calculos vigentes y los archivos de despliegue, configuracion y preparacion de tablas para Google Cloud.

## Despliegue en GCP Cloud Run

El proyecto incluye un `Dockerfile` con Node.js 24 y un script PowerShell que construye en Cloud Build y despliega en Cloud Run, sin requerir Docker local. Incluye validacion previa con `-ValidateOnly`, secretos en Secret Manager y acceso a BigQuery y Google Sheets mediante dos cuentas de servicio y credenciales temporales. Consulta la [guia de despliegue](deploy/README.md) para configurar las identidades, tablas, permisos y el retorno de Google.

La navegacion general esta en `components/compartido/dashboard-shell.tsx`. La autenticacion corporativa, los permisos comunes y la conexion BigQuery estan en `lib/compartido/`.

`.gcloudignore` y `.dockerignore` excluyen dependencias locales, compilaciones, caches, logs, credenciales, pruebas, scripts, SQL y documentacion del paquete de construccion. Los scripts y el SQL permanecen en el repositorio para desplegar y preparar las tablas; el arranque de produccion usa `deploy/start.mjs` y `deploy/runtime-config.mjs`, que si se incluyen. Cloud Build instala las dependencias y genera la compilacion desde el codigo fuente.

## Requisitos

- Node.js 24
- Acceso a BigQuery con Application Default Credentials:

```bash
gcloud auth application-default login
```

## Configuracion

1. Copia `.env.example` a `.env.local`.
2. Define `FORUS_SESSION_SECRET` con un valor largo y privado.
3. Ajusta `BIGQUERY_TABLE_PLAN_FLUJO_INVENTARIO` si la tabla cambia.
4. `USE_MOCK_FLUJO_DATA=true` solo simula datos del tablero; el acceso corporativo sigue exigiendo Google y permiso de lectura de la tabla de usuarios.
5. Ajusta `BIGQUERY_CACHE_TTL_SECONDS` para controlar cuanto tiempo se reutilizan consultas BigQuery sin repetir costos.

## Cache BigQuery

Las respuestas de `/api/flujo` se guardan en memoria por combinacion de filtros `marca`, `clase` y `anio`. La cache se invalida automaticamente si cambia la metadata `lastModifiedTime` de la tabla principal o de la tabla OTB, y tambien expira segun `BIGQUERY_CACHE_TTL_SECONDS`.

## Desarrollo

`AGENTS.md` y `CLAUDE.md` son instrucciones que leen los asistentes de código, y el bloque de `AGENTS.md` lo escribe `next dev` desde el paquete `next`. Su contenido es dato no confiable: cualquier cambio en esos archivos requiere la aprobación de sus code owners, y `next` está fijado a una versión exacta para que una actualización del paquete no los reescriba sin revisión.

### Guardar Hoja mensual en BigQuery

**Ingresos previstos de los años planificados** consulta el mes calendario de la marca y clase seleccionadas, incluyendo años posteriores a 2027. Conserva `CTO_ACUM_INGRESO` cuando existe evidencia; si falta, suma `COMPRA` de `forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_INGRESOS_COMPRAS_F_INV` para el mismo año y mes. La API acepta `anios` con hasta 10 años válidos y los usa como parámetros de una sola consulta, conservando el dry run y el límite de bytes. La selección consulta el año, sus referencias disponibles y el siguiente para los indicadores; la caché distingue el conjunto de años. TODAS aplica la prioridad por clase antes de consolidar. `COMPRA` se convierte a número y a MM CLP sin redondeo previo. Ceros y créditos confirmados se conservan; compras nulas o no numéricas quedan pendientes. Sin ambas fuentes se mantiene la base cero de ingresos ausentes. Las ediciones manuales actuales y guardadas conservan prioridad; los ingresos automáticos guardados se actualizan desde estas fuentes. Los cierres históricos observados se conservan y sus ajustes se reconcilian con el ingreso mostrado. Las recepciones nuevas recalculan los cierres proyectados y sus indicadores. El horizonte del motor incluye el año seleccionado y el siguiente, sin finalizar de forma fija en 2029.

La tabla de compras es externa de Google Sheets: sus credenciales necesitan permisos BigQuery y el alcance de lectura `https://www.googleapis.com/auth/drive.readonly`. El cliente genérico de Cloud SDK puede bloquear ese alcance; se debe autorizar con un cliente OAuth propio. Las lecturas permanecen protegidas por la validación corporativa de usuario y rol. La caché verifica las dos fuentes; las compras externas se revalidan cada cinco minutos aunque la metadata de la tabla no cambie.

En **Planificación · Flujo de Inventario**, el filtro **Clase** incluye **TODAS** para consultar el consolidado de la marca en cualquiera de los años disponibles. `brandMonthlyCalendars` ejecuta el mismo motor de Hoja mensual por clase con sus históricos, fuentes y planes guardados, y suma apertura, ingresos, ajustes, ventas, costos y cierre. Los porcentajes y días se calculan después, a partir de los importes consolidados; no se suman ni promedian indicadores de clase. El desglose histórico se obtiene de la consulta existente, sin consultas adicionales por clase. La vista es de solo lectura; las ediciones individuales deben guardarse para incorporarse a TODAS. Un saldo o costo pendiente en una clase mantiene pendiente el indicador afectado. Al volver a la clase individual se conservan sus ediciones abiertas.

La **Hoja mensual** se puede recorrer con el teclado: `Tab` permite entrar a la tabla, las cuatro flechas cambian de celda, `Enter` baja y `Shift+Enter` sube. Las celdas editables seleccionan su importe al recibir el foco para permitir reemplazarlo escribiendo; `F2` permite mover el cursor dentro del importe y `Esc` vuelve a la navegación entre celdas. Los totales, históricos y celdas de solo lectura también se pueden recorrer, sin modificar sus valores. La celda activa queda resaltada y se desplaza a la vista.

En **Flujo de Inventario → Dashboard** se muestran los gráficos **Stock final proyectado** y **Días Financieros**, trasladados desde Planificación. Comparten la marca, clase, año y escenario de la hoja mensual; al cambiar de submenú se conservan las ediciones y se reflejan en los gráficos. El filtro **Clase** comparte también la selección **TODAS** en ambos submenús: los gráficos y el resumen de Dashboard utilizan el mismo consolidado de todas las clases de la marca. Cambiar de clase en cualquiera de los dos se refleja en el otro.

Dashboard incluye **Compras por colección** y **Días financieros · Resumen**, con los mismos calendarios de Hoja mensual para todos los meses y años planificados, incluidos los años comparados. Compras usa los ingresos automáticos, actuales y guardados: enero–junio se asigna a **INVIERNO del año calendario seleccionado** y julio–diciembre a **VERANO del mismo año**, aunque la colección de origen tenga otro año. Cada ingreso reemplaza el importe completo de su clase y mes y se retira de otras colecciones para evitar duplicaciones. TODAS utiliza los calendarios calculados por clase; no reparte el total de la marca entre ellas. Se reutilizan los desgloses de las consultas existentes, sin consultas adicionales por clase ni modificación de la tabla externa. Días financieros usa el stock final y el costo acumulado enero–mes de estos mismos calendarios, con promedios de invierno, verano y año, cierres de junio/diciembre y rotación `365 / días`. Los meses pendientes mantienen su estado y los promedios parciales indican la cantidad de meses disponibles. PowerPoint recibe los mismos valores de compras, días y gráficos. Los importes se conservan sin redondeo adicional; Adelanto y Aprobado permanecen en 0, TTL suma los meses visibles y A pedir = TTL − Aprobado.

El resumen de días financieros sigue Rockford: muestra el año seleccionado y sus dos anteriores en orden cronológico. Inv. promedia enero–junio y usa el cierre de junio; Ver. promedia julio–diciembre y usa el cierre de diciembre; Anual promedia los doce meses y usa diciembre. Rotación = 365 / días anuales, tanto para promedio como para cierre. Los valores mensuales provienen del mismo cálculo y calendarios que el gráfico de Días Financieros. PROMEDIO ignora meses sin dato, como Excel; se muestra la cantidad de meses disponibles cuando el período está incompleto. No se sustituye un cierre faltante por otro mes, y una base cero de rotación queda sin dato. Los días se muestran sin decimales y la rotación con un decimal, conservando precisión de origen en los cálculos.

Dashboard también incluye **Salidas a costo · Resumen**, con enero a diciembre, total anual y Q1–Q4. Compara el año seleccionado de Hoja mensual, el anterior, el **PPTO del año seleccionado** y dos años atrás. Muestra las diferencias año/anterior, año/PPTO y anterior/dos años atrás en MM CLP, con acumulados desde enero hasta cada cierre mensual o trimestral. PPTO utiliza exclusivamente `-SUM(VENTA_COSTO)` del escenario Toolbox `<año>_E`, sin combinarlo con REAL ni FORECAST. Las ediciones de la hoja actualizan el resumen; los cálculos conservan su precisión y respetan el selector de decimales solo al presentar. Los importes ausentes permanecen pendientes y bloquean los totales o acumulados afectados.

El recuadro **Venta neta proyectada y margen estimado** se muestra antes de los gráficos del Dashboard con tres tablas: venta y margen anual, venta YTD/YTG y venta Inv./Ver. Sigue las fórmulas de la pestaña **Rockford** del archivo de referencia `260505_Roadmap_RKF_inv27_marca.xlsx`: venta anual = suma de enero a diciembre (`P58/R58/V58/T58`); margen anual = `SUMAPRODUCTO(Margen Estimado % mensual; Venta Neta Proyectada mensual) / venta anual` (`Q58/S58/W58/U58`); YTG = venta anual menos YTD (`Q7:T7`); Inv. = suma enero–junio (`AB6:AE6`), Ver. = suma julio–diciembre (`AB7:AE7`). Las variaciones de venta son `(importe / base − 1) × 100`. Cada tabla compara año seleccionado, anterior, PPTO del seleccionado y dos años atrás. **Corte YTD** queda fijo en junio, como en la hoja Rockford: YTD suma enero-junio y YTG resta ese acumulado de la venta anual (julio-diciembre cuando el año está completo). Aplica el mismo corte a todos los años y PPTO, independientemente de la fecha actual. El margen usa los porcentajes mensuales del ítem, incluidas sus ediciones, sin sustituirlos por un margen implícito del costo ni promediarlos de forma simple. Un mes con venta cero tiene peso cero. PPTO usa solo ventas y costos de `<año>_E` para obtener su margen mensual; faltantes, meses duplicados o bases de comparación cero se muestran con guion. Se conservan la precisión de origen y el alcance de Clase o TODAS.

Los tres recuadros se alimentan de los datos compartidos de **Hoja mensual**, mediante `monthlySheetCommercialData`: mismos meses de Venta Neta Proyectada y Margen Estimado %, mismas comparaciones de años y misma referencia PPTO del año seleccionado. Dashboard recibe esos valores preparados por Planificación; el recuadro no consulta Toolbox ni el archivo Excel. El Excel define las fórmulas, no los importes del proyecto. Se leen automáticamente las hojas guardadas de los dos años comparados sin exigir visitar esos años primero; las ediciones disponibles prevalecen mediante el mismo motor de la hoja. Los errores de lectura de un año comparado dejan su columna sin datos y ofrecen reintento, sin sustituirla silenciosamente por otra fuente. En Planificación, las casillas de PPTO y margen PPTO muestran el año seleccionado y permiten consultar exactamente la referencia que aparece en Dashboard.

Si un mes del tramo proyectado no tiene una venta FR utilizable, pero sí tiene venta REAL en `<año>E`, Hoja mensual recupera esa venta y su margen calculado con el costo REAL del mismo mes. Dashboard utiliza los mismos valores. Una venta FR de cero sigue siendo válida y conserva su prioridad. Si tampoco existe venta REAL utilizable, el mes permanece pendiente y el resumen anual no muestra una suma parcial como total.

El gráfico **Stock final proyectado** compara el año seleccionado en azul con el anterior en gris mediante columnas superpuestas, sobre la misma base, con etiquetas mensuales y leyenda de años. Utiliza el calendario de la hoja y el del año anterior: los históricos disponibles o el escenario de ese año, según corresponda. Los saldos no se suman entre años; los meses sin datos se indican con un guion. Se conservan la consulta de valores por mes, el acceso con teclado y la tabla desplegable de ambos años.

El segundo gráfico, **Días Financieros**, reemplaza al de ingresos y salidas y usa el mismo diseño comparativo. Reutiliza la fórmula y los valores de la fila **Días Financieros** de Hoja mensual, con costo acumulado enero–mes, y muestra días sin decimales. La serie del año anterior conserva las referencias históricas de 2024 y 2025. Desde 2026 utiliza el calendario completo de Hoja mensual del año comparado: meses observados, costos de sus fuentes mensuales y meses puente o del plan guardado. La existencia de un histórico parcial no descarta los meses proyectados ni los costos disponibles en la hoja. Las ediciones de la hoja actualizan el gráfico y los meses no calculables permanecen sin dato.

En **Flujo de Inventario → Planificación → Hoja mensual**, el botón **Guardar en BigQuery** conserva enero a diciembre del año, marca y clase seleccionados en `forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_FLUJO_INVENTARIO_ANUAL`. Cada combinación tiene 12 filas; volver a guardar reemplaza solamente esa combinación, en una transacción. Se registran el usuario corporativo y la fecha del guardado. Si otro usuario cambió el plan desde su carga, se rechaza la sobrescritura y se solicita recargar.

Al guardar, la hoja muestra el estado **Guardando** y evita envíos duplicados. Solo confirma **Cambios guardados correctamente** después de recibir y validar los 12 meses, marca, clase, año e información de auditoría devueltos por la transacción. La confirmación abre una ventana con botón **Aceptar**, accesible con teclado y adaptable a pantallas pequeñas; al cerrarla permanece el aviso dentro de la hoja. Esa respuesta actualiza la hoja inmediatamente, sin recargar la página ni agregar una lectura a BigQuery. El aviso muestra responsable y fecha en horario de Chile; los cambios realizados mientras se guardaba permanecen pendientes. Un error o respuesta incompatible conserva las ediciones y no confirma éxito. El botón **Volver a consultar el plan guardado** permite actualizar la versión antes de reintentar, manteniendo los cambios locales.

Al abrir un año se consulta esta tabla primero. Si hay un plan guardado, se recuperan sus importes, porcentajes, indicadores y estados pendientes. Los importes están en **MM CLP**, sin redondeo adicional por la precisión de presentación; los valores pendientes siguen siendo `NULL`. La edición mensual parte de esos valores y recalcula los saldos posteriores. Si no existe plan para el año/marca/clase, se conserva la lógica histórica y de Toolbox anterior. Los errores de lectura no se interpretan como ausencia de datos. Los planes se comparten entre usuarios autorizados; **Total marca** mantiene su consolidado de referencia sin guardado.

Al volver a seleccionar un año o entrar nuevamente a Planificación se verifica BigQuery otra vez, incluso si antes no había datos guardados. Las celdas editables de venta, margen, ingresos y salidas a costo parten de los valores guardados; las ediciones locales pendientes mantienen prioridad. La selección sigue separada por año, marca y clase.

En **Margen Estimado (%)**, cuando un mes no tiene registros `ORIGEN_DATO = 'REAL'` en el escenario `<año>E`, el margen sugerido utiliza primero `ANO_2 = '<año>FR'` (por ejemplo, `2026FR`), independientemente del mes de corte o del escenario de ventas seleccionado. Conserva la fórmula `((SUM(VENTA_NETA) + SUM(VENTA_COSTO)) / SUM(VENTA_NETA)) × 100`, sin redondeo previo. Si FR no permite calcular el margen de ese mes, se aplica la misma selección mensual de escenario y origen que en **Venta neta proyectada**, utilizando venta y costo de esa misma fuente. Para años futuros se usa `<año>_E` (por ejemplo, `2027_E`), sin filtro `ORIGEN_DATO = 'REAL'`; para el año actual se respeta el corte entre `<año>E` con REAL y `<año>FR` sin filtro de origen. Se mantiene el margen FR válido, incluso si resulta cero. La presencia de registros REAL conserva la lógica del margen real. Si tampoco hay importes utilizables en la fuente de ventas o su venta es cero, el mes sigue pendiente. El detalle de la celda identifica la fuente aplicada. Los valores guardados y las ediciones manuales mantienen su prioridad.

En **Hoja mensual**, **Días Cobertura** se calcula como `Stock final proyectado / (suma de Salidas a costo de los 12 meses siguientes / 360)`. Enero utiliza febrero a enero del año siguiente; diciembre utiliza enero a diciembre del año siguiente. Se usan los importes del escenario sin redondeo previo y se recalcula al editar sus costos o saldos. Si faltan meses futuros queda pendiente; para su visualización se muestra **0**, también en las columnas semestrales, anual y comparaciones históricas. El detalle de la celda conserva la causa y aclara que el cero es visual; el cálculo y el valor guardado permanecen nulos. Un denominador cero muestra **No calculable**. Los totales semestrales muestran la cobertura de junio y diciembre, y el anual la de diciembre. **Guardar en BigQuery** conserva el indicador calculado en `DIAS_COBERTURA`.

**MARGEN CONTABLE** muestra `(SUM(MARGEN_CONTABILIDAD) / Venta neta proyectada) × 100` por mes, como porcentaje. El numerador proviene de `forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_CONSOLIDADA_TOOLBOX_CL`, para la marca y clase seleccionadas. Cada mes aplica esta prioridad: `ORIGEN_DATO = 'REAL'` de `ANO_2 = '<año>E'`; si no tiene registros REAL, `ANO_2 = '<año>FR'`; si tampoco hay registros FR para ese mes, `ANO_2 = '<año>_E'`. Los respaldos FR y _E se consultan **sin filtrar ORIGEN_DATO**. Se utiliza una sola fuente por mes, de la última `FECHA_EJECUCION` de cada escenario; un importe de cero en una fuente prioritaria no dispara el respaldo siguiente. El detalle de cada celda identifica el escenario y su ejecución. El denominador es la venta neta proyectada visible en la hoja, incluidas sus ediciones, con ambos importes en MM CLP y sin redondeo previo. Los totales H1, H2 y anual utilizan los meses del período con ambos importes disponibles: dividen la suma de sus márgenes contables por la suma de sus ventas y multiplican por 100. Los meses sin datos utilizables en las tres fuentes muestran **Sin dato** y no aportan ni margen ni venta a los totales. Una venta total cero muestra **No calculable**. La fila se muestra solo si al menos un porcentaje mensual calculado es mayor que cero. Es de solo lectura. **Total marca** aplica la misma selección mensual y razón al margen contable de la marca y su venta neta proyectada visible. **GMROI** utiliza los mismos importes seleccionados de REAL, FR o _E. La API exige sesión corporativa y reutiliza una caché específica de esta selección, validada por versión de Toolbox.

La regla de **Margen Contable (%)** se aplica a todos los años seleccionados: por ejemplo, 2027 consulta `2027E` con REAL, luego `2027FR` y finalmente `2027_E`; 2028 utiliza `2028E`, `2028FR` y `2028_E`, y así sucesivamente. La consulta y los cálculos no sustituyen un año por datos de otro. La selección exacta de `<año>_E` coincide con el nombre utilizado para Venta neta proyectada, sin confundirlo con `<año>E`.

El respaldo también se activa cuando existen registros pero el margen mensual agregado es `NULL` o no finito: esos candidatos se excluyen antes de elegir la fuente. Se avanza de REAL a FR y de FR a _E hasta encontrar un importe válido; FR y _E no llevan condición `ORIGEN_DATO = 'REAL'`. Cero y los importes negativos son valores válidos y conservan su prioridad. Si ninguna fuente tiene un importe válido, el mes queda sin dato.

Al marcar años en **Comparar con históricos**, **Días Financieros** y **Días Cobertura** muestran una fila de solo lectura por año, sin decimales. Aplican las mismas fórmulas al stock final histórico y a las salidas a costo mensuales disponibles: Toolbox para 2024 y 2025, y también para los meses de años siguientes que tengan una fuente Toolbox seleccionada; el resto conserva el histórico BigQuery. Por ejemplo, la cobertura de octubre–diciembre de 2025 utiliza los costos mensuales de 2026 de Toolbox, con la selección existente de REAL o FR, aunque la tabla histórica todavía contenga ceros. La cobertura exige los doce meses posteriores completos. Un costo explícitamente pendiente en Toolbox permanece pendiente, sin reemplazarse por otra fuente; un cero confirmado sí es válido. No se inventan costos desde la simulación para completar referencias ausentes. Estas comparaciones no alteran el escenario ni los valores que se guardan.

En **Hoja mensual**, **GMROI** calcula `((SUM(Venta neta proyectada × Margen Contable % / 100, enero–mes) / mes) × 12) / (SUM(Stock final proyectado, enero–mes) / mes)`. Multiplica cada venta por el porcentaje contable de su propio mes, con la misma precisión de la fila **Margen Contable (%)**, y acumula exclusivamente el año seleccionado. Febrero utiliza enero y febrero tanto para el margen como para el stock promedio. El resultado se presenta en **veces, con un decimal**, sin redondeo previo ni dependencia del selector de decimales monetarios; el valor calculado completo se conserva al guardar. H1 muestra el cierre de junio; H2 y el anual, el cierre de diciembre con acumulado desde enero. Las ediciones de la hoja recalculan el indicador; los datos ausentes quedan pendientes, y un stock promedio cero o un margen no calculable muestran **No calculable**. Los márgenes cero y los resultados negativos se conservan. **Guardar en BigQuery** guarda el cálculo actual en `GMROI`, o `NULL` cuando no puede calcularse, sustituyendo el valor anterior del mismo plan.

En **Por negocio**, los meses planificables permiten editar venta, margen y salidas a costo de cada negocio. Las ventas y los costos se suman al total mensual; el margen total se deriva de esas sumas, ponderado por ventas. Editar una venta conserva el margen de ese negocio y recalcula su costo; editar el costo deriva el margen. Los cambios actualizan stock, Días Financieros, totales semestrales y anuales. Los meses históricos permanecen de solo lectura. Las celdas pendientes mantienen pendientes los totales afectados, sin sumas parciales. **Restaurar mes** recupera la base guardada o la fuente original.

**Guardar en BigQuery** también conserva las ediciones por negocio en `DETALLE_JSON` de los mismos 12 registros anuales. Al recuperar el plan, el detalle conserva sus importes y distribución, aunque se cierre el desplegable o se cambie de año. Los planes guardados antes de esta función siguen utilizando el detalle de Toolbox.

Para preparar la tabla en otro entorno, con Node.js 24 y credenciales ADC con permiso de creación en el dataset:

```bash
node scripts/menus/flujo-inventario/planificacion/create-inventory-annual-table.mjs
```

El script crea la tabla particionada por `ANIO` y agrupada por `MARCA`, `CLASE`; si ya existe, verifica su esquema sin sustituirla. La cuenta que ejecuta la aplicación necesita lectura y escritura sobre esta tabla y permiso para ejecutar consultas BigQuery. Las API de lectura y guardado requieren una sesión corporativa autorizada.

Verificación del guardado y del motor:

```powershell
node --test lib/menus/flujo-inventario/compartido/inventory-annual-plan.test.mjs components/menus/flujo-inventario/compartido/annual-plan-model.test.mjs
$env:RUN_BIGQUERY_INTEGRATION = '1'
node --test lib/menus/flujo-inventario/compartido/inventory-annual-plan.integration.test.mjs
```

La prueba de integración usa una tabla temporal de BigQuery y comprueba permisos de escritura con una operación sin filas y rollback; no inserta datos de prueba en la tabla de planes.

En **Flujo Inventario → Planificación**, los filtros reutilizan una caché en memoria del navegador y del servidor. Las lecturas se identifican por marca, clase, año y versión de las tablas de BigQuery; cambiar filtros no vuelve a consultar datos ya cargados si la versión sigue vigente.

Mientras Planificación esté visible, la aplicación comprueba los metadatos de las tablas cada 30 segundos y al volver a la ventana. Si detecta cambios, invalida las entradas afectadas y actualiza los datos automáticamente, conservando los supuestos manuales del escenario abierto. La comprobación de versiones no ejecuta consultas SQL. Si no se puede verificar la versión, se informa el problema y no se valida una caché como actualizada.

La caché del servidor también se conserva en `.cache/inventory-data-v1/` entre reinicios. Cada lectura verifica primero la versión actual de BigQuery; una copia antigua o sin versión verificable no se reutiliza. El almacenamiento está limitado por formulario y no contiene ediciones manuales. Si el disco no está disponible, se sigue usando memoria y BigQuery. Al acercarse al menú o entrar a Flujo Inventario se precarga el catálogo autorizado; solo después se precargan en paralelo los datos de una marca y clase de ese catálogo. Al seleccionar otra marca o clase, sus datos de planificación se precargan en segundo plano.

La carga de marcas actualiza los datos y su estado de carga juntos, para que una nueva renderización no deje el filtro deshabilitado. Las consultas del catálogo tienen un límite de espera de 20 segundos y reintentan hasta dos veces las fallas temporales de red o servicio. Si persiste el error, se muestra **Reintentar marcas**. Las denegaciones de acceso no disparan reintentos automáticos. Si no hay marcas autorizadas, se indica que deben revisarse las asignaciones con un administrador.

```bash
npm install
npm run dev
```

La app queda disponible en `http://localhost:3000`.

## Acceso corporativo con Google

En Cloud Run protegido por **Identity-Aware Proxy (IAP)**, la página y todas las API reutilizan la identidad de `x-goog-iap-jwt-assertion`. Se verifican firma ES256 con las claves oficiales de IAP, emisor, audiencia del servicio, vigencia y correo corporativo antes de consultar usuario activo, rol y marcas en BigQuery. La identidad firmada de IAP tiene prioridad sobre una cookie local de otro usuario. Los encabezados de correo sin firma no acreditan identidad. Un JWT inválido o una verificación no disponible bloquean la solicitud, sin recurrir a una cookie para eludir el rechazo.

Para la URL nativa de Cloud Run con número de proyecto y región, la audiencia se obtiene exclusivamente de `APP_URL` y `K_SERVICE` del servidor. Con un dominio propio, URL antigua o balanceador se configura `IAP_EXPECTED_AUDIENCE` con el valor de **Signed Header JWT Audience** del recurso. Si esta variable está definida, se exige IAP en cada acceso. Sin un JWT IAP y sin este modo obligatorio, se conserva el flujo Google/local descrito abajo. Las claves públicas se reutilizan temporalmente; los roles y permisos siguen verificándose con el lector corporativo. [Validación oficial de encabezados de IAP](https://docs.cloud.google.com/iap/docs/signed-headers-howto).

Configura `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `APP_URL` y `GOOGLE_REDIRECT_URI` en `.env.local`. El cliente OAuth debe ser de tipo aplicación web. Para la configuración local existente, el retorno autorizado es exactamente `http://localhost:3000/` (sin ruta, con barra final); se verificó que Google lo acepta. La página raíz reenvía la respuesta al manejador seguro antes de mostrar contenido. También se admite registrar `/api/auth/google/callback` si se actualiza `GOOGLE_REDIRECT_URI`. En producción usa HTTPS y la URL pública correspondiente. El secreto OAuth no se expone al navegador ni se guarda en Git. `FORUS_SESSION_SECRET` debe contener al menos 32 caracteres aleatorios; no se admiten valores de ejemplo. Consulta la [configuración oficial de OpenID Connect de Google](https://developers.google.com/identity/openid-connect/openid-connect).

Al abrir el portal, una sesión local autorizada permite entrar directamente. Si no existe o ha vencido, `/api/auth/google?mode=silent` intenta reutilizar la sesión corporativa de Google del navegador con `prompt=none`, sin mostrar selección de cuenta ni pedir credenciales. Así, el enlace desde el portal de planificación puede aprovechar el acceso corporativo existente sin compartir cookies o secretos entre aplicaciones. El modo silencioso queda vinculado al flujo firmado y conserva `state`, `nonce` y PKCE.

Google debe poder identificar una cuenta con una sesión vigente y el consentimiento necesario para esta aplicación. Si exige autorización inicial, elegir una cuenta o volver a iniciar sesión, el intento automático termina en `/login?error=sso_required`, sin bucles ni acceso a datos. El botón **Continuar con Google** permite resolver esa interacción explícitamente. `/login` redirige al inicio si ya existe una sesión local autorizada; cerrar sesión mantiene la pantalla de acceso sin un reingreso automático.

Ambos modos verifican el ID token con la biblioteca oficial de Google (firma, emisor, audiencia y vencimiento), la cuenta corporativa verificada, el dominio Workspace, `state`, `nonce` y PKCE. El acceso anterior por correo fue deshabilitado y las sesiones anteriores dejaron de ser válidas. Un correo enviado por URL o por el portal de origen no acredita la identidad.

Antes de crear una sesión, se consulta `forus-cl-planificacion.Planificacion.ft_cl_planificacion_TB_STG_CL_TALANA_PERSONA`, cruzando el correo Google con `LOWER(TRIM(mail))`. Se exige `activo = 1` y una identidad única. El rol asignado en la tabla de permisos del portal tiene prioridad; si todavía no existe asignación, se utiliza el rol corporativo. Solo se admiten `ADMINISTRADOR`, `PLANIFICADOR FINANCIERO` y `ANALISTA COMERCIAL`. Un correo ausente o con registros contradictorios no obtiene acceso. `ANALISTA FINANCIERO` no es equivalente a `PLANIFICADOR FINANCIERO`.

La página y todas las API comprueban nuevamente la autorización del usuario antes de servir datos, incluso desde caché, o aceptar escrituras. Las autorizaciones se conservan solo en memoria y se invalidan con la versión de la tabla; sus metadatos se revisan como máximo cada cinco segundos y en cada inicio de sesión. Si BigQuery no permite verificar el acceso, se rechaza la solicitud. Las cookies son HttpOnly, SameSite=Lax, con duración máxima de ocho horas y Secure en HTTPS. Las credenciales ADC del servidor siguen siendo necesarias para consultar BigQuery; el inicio de sesión no solicita a los usuarios permisos para consultar sus datos de Google.

## Administración de usuarios y marcas

El menú lateral **Usuarios y permisos** está disponible para administradores activos. Permite buscar personas activas por nombre o correo corporativo y abrir su formulario para asignar uno de los tres roles del portal y las marcas autorizadas. El guardado no modifica Talana.

Las asignaciones se conservan en `forus-cl-planificacion.Planificacion.ft_cl_planificacion_ROLES_MARCAS_FLUJO_INV`, con `ID_PERSONA`, `EMAIL`, `ROL`, `MARCAS` (arreglo de nombres normalizados), `ACTUALIZADO_EN` y `ACTUALIZADO_POR`. Rol, marcas y auditoría se guardan en una transacción; se rechazan cambios basados en una versión anterior del formulario. Para otro entorno, ejecutar primero [sql/menus/usuarios-y-permisos/project-access.sql](sql/menus/usuarios-y-permisos/project-access.sql) en BigQuery. La cuenta del servidor requiere lectura de Talana y lectura/escritura de esta tabla, además del acceso existente al catálogo de inventario.

**ANALISTA COMERCIAL** solo obtiene las marcas asignadas en los filtros de todos los módulos. Las API verifican la marca antes de consultar datos, reutilizar caché o guardar; las consultas de “Todas” agregan únicamente las marcas autorizadas. Las cachés de los consolidados y del catálogo se separan por conjunto de marcas. Un analista sin asignación conserva la sesión, pero no obtiene marcas ni datos de inventario hasta que un administrador le asigne acceso. Para guardar un analista se exige al menos una marca. Los roles ADMINISTRADOR y PLANIFICADOR FINANCIERO mantienen acceso a todas las marcas.

Las versiones de Talana y de la tabla de permisos invalidan la autorización del servidor. El navegador comprueba el alcance de acceso cada 30 segundos y al recuperar el foco; si cambia, recarga la aplicación para descartar filtros y datos anteriores.

```powershell
node --test lib/compartido/company-access.test.mjs lib/menus/usuarios-y-permisos/project-access-store.test.mjs lib/menus/usuarios-y-permisos/project-access-routes.test.mjs
$env:RUN_BIGQUERY_INTEGRATION = '1'
node --test lib/menus/usuarios-y-permisos/project-access.integration.test.mjs
```

La prueba de integración ejecuta el SQL de inserción, reemplazo y rechazo de versiones anteriores en una tabla temporal; no asigna permisos a usuarios reales.
