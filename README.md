# Plan_flujo_financiero

Aplicacion web para visualizar un resumen ejecutivo del flujo financiero de inventario desde BigQuery.

## Despliegue en GCP Cloud Run

El proyecto incluye un `Dockerfile` de produccion y un script PowerShell que construye en Cloud Build y despliega en Cloud Run, sin requerir Docker local. Consulta la [guia de despliegue](deploy/README.md) para configurar la cuenta de servicio, BigQuery, Secret Manager y el inicio de sesion con Google.

## Requisitos

- Node.js 22+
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

### Guardar Hoja mensual en BigQuery

En **Flujo de Inventario → Planificación → Hoja mensual**, el botón **Guardar en BigQuery** conserva enero a diciembre del año, marca y clase seleccionados en `forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_FLUJO_INVENTARIO_ANUAL`. Cada combinación tiene 12 filas; volver a guardar reemplaza solamente esa combinación, en una transacción. Se registran el usuario corporativo y la fecha del guardado. Si otro usuario cambió el plan desde su carga, se rechaza la sobrescritura y se solicita recargar.

Al abrir un año se consulta esta tabla primero. Si hay un plan guardado, se recuperan sus importes, porcentajes, indicadores y estados pendientes. Los importes están en **MM CLP**, sin redondeo adicional por la precisión de presentación; los valores pendientes siguen siendo `NULL`. La edición mensual parte de esos valores y recalcula los saldos posteriores. Si no existe plan para el año/marca/clase, se conserva la lógica histórica y de Toolbox anterior. Los errores de lectura no se interpretan como ausencia de datos. Los planes se comparten entre usuarios autorizados; **Total marca** mantiene su consolidado de referencia sin guardado.

Al volver a seleccionar un año o entrar nuevamente a Planificación se verifica BigQuery otra vez, incluso si antes no había datos guardados. Las celdas editables de venta, margen, ingresos y salidas a costo parten de los valores guardados; las ediciones locales pendientes mantienen prioridad. La selección sigue separada por año, marca y clase.

En **Por negocio**, los meses planificables permiten editar venta, margen y salidas a costo de cada negocio. Las ventas y los costos se suman al total mensual; el margen total se deriva de esas sumas, ponderado por ventas. Editar una venta conserva el margen de ese negocio y recalcula su costo; editar el costo deriva el margen. Los cambios actualizan stock, Días Financieros, totales semestrales y anuales. Los meses históricos permanecen de solo lectura. Las celdas pendientes mantienen pendientes los totales afectados, sin sumas parciales. **Restaurar mes** recupera la base guardada o la fuente original.

**Guardar en BigQuery** también conserva las ediciones por negocio en `DETALLE_JSON` de los mismos 12 registros anuales. Al recuperar el plan, el detalle conserva sus importes y distribución, aunque se cierre el desplegable o se cambie de año. Los planes guardados antes de esta función siguen utilizando el detalle de Toolbox.

Para preparar la tabla en otro entorno, con Node.js 24 y credenciales ADC con permiso de creación en el dataset:

```bash
node scripts/create-inventory-annual-table.mjs
```

El script crea la tabla particionada por `ANIO` y agrupada por `MARCA`, `CLASE`; si ya existe, verifica su esquema sin sustituirla. La cuenta que ejecuta la aplicación necesita lectura y escritura sobre esta tabla y permiso para ejecutar consultas BigQuery. Las API de lectura y guardado requieren una sesión corporativa autorizada.

Verificación del guardado y del motor:

```powershell
node --test lib/inventory-annual-plan.test.mjs components/flujo-inventario/annual-plan-model.test.mjs
$env:RUN_BIGQUERY_INTEGRATION = '1'
node --test lib/inventory-annual-plan.integration.test.mjs
```

La prueba de integración usa una tabla temporal de BigQuery y comprueba permisos de escritura con una operación sin filas y rollback; no inserta datos de prueba en la tabla de planes.

En **Flujo Inventario → Planificación**, los filtros reutilizan una caché en memoria del navegador y del servidor. Las lecturas se identifican por marca, clase, año y versión de las tablas de BigQuery; cambiar filtros no vuelve a consultar datos ya cargados si la versión sigue vigente.

Mientras Planificación esté visible, la aplicación comprueba los metadatos de las tablas cada 30 segundos y al volver a la ventana. Si detecta cambios, invalida las entradas afectadas y actualiza los datos automáticamente, conservando los supuestos manuales del escenario abierto. La comprobación de versiones no ejecuta consultas SQL. Si no se puede verificar la versión, se informa el problema y no se valida una caché como actualizada.

La caché del servidor también se conserva en `.cache/inventory-data-v1/` entre reinicios. Cada lectura verifica primero la versión actual de BigQuery; una copia antigua o sin versión verificable no se reutiliza. El almacenamiento está limitado por formulario y no contiene ediciones manuales. Si el disco no está disponible, se sigue usando memoria y BigQuery. Para reducir la primera entrada, el catálogo y los datos de la selección inicial se precargan en paralelo al acercarse al menú o entrar a Flujo Inventario; al seleccionar otra marca o clase, su planificación empieza a cargarse desde Histórico.

```bash
npm install
npm run dev
```

La app queda disponible en `http://localhost:3000`.

## Acceso corporativo con Google

Configura `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `APP_URL` y `GOOGLE_REDIRECT_URI` en `.env.local`. El cliente OAuth debe ser de tipo aplicación web. Para la configuración local existente, el retorno autorizado es exactamente `http://localhost:3000/` (sin ruta, con barra final); se verificó que Google lo acepta. La página raíz reenvía la respuesta al manejador seguro antes de mostrar contenido. También se admite registrar `/api/auth/google/callback` si se actualiza `GOOGLE_REDIRECT_URI`. En producción usa HTTPS y la URL pública correspondiente. El secreto OAuth no se expone al navegador ni se guarda en Git. `FORUS_SESSION_SECRET` debe contener al menos 32 caracteres aleatorios; no se admiten valores de ejemplo. Consulta la [configuración oficial de OpenID Connect de Google](https://developers.google.com/identity/openid-connect/openid-connect).

El botón **Continuar con Google** verifica el ID token con la biblioteca oficial de Google (firma, emisor, audiencia y vencimiento), la cuenta corporativa verificada, el dominio Workspace, `state`, `nonce` y PKCE. El acceso anterior por correo fue deshabilitado y las sesiones anteriores dejaron de ser válidas.

Antes de crear una sesión, se consulta `forus-cl-planificacion.Planificacion.ft_cl_planificacion_TB_STG_CL_TALANA_PERSONA`, cruzando el correo Google con `LOWER(TRIM(mail))`. Se exige `activo = 1` y uno de estos roles exactos: `ADMINISTRADOR`, `PLANIFICADOR FINANCIERO`, `ANALISTA COMERCIAL`. Un correo ausente o con registros contradictorios no obtiene acceso. `ANALISTA FINANCIERO` no es equivalente a `PLANIFICADOR FINANCIERO`.

La página y todas las API comprueban nuevamente la autorización del usuario antes de servir datos, incluso desde caché, o aceptar escrituras. Las autorizaciones se conservan solo en memoria y se invalidan con la versión de la tabla; sus metadatos se revisan como máximo cada cinco segundos y en cada inicio de sesión. Si BigQuery no permite verificar el acceso, se rechaza la solicitud. Las cookies son HttpOnly, SameSite=Lax, con duración máxima de ocho horas y Secure en HTTPS. Las credenciales ADC del servidor siguen siendo necesarias para consultar BigQuery; el inicio de sesión no solicita a los usuarios permisos para consultar sus datos de Google.
