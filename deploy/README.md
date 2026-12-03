# Despliegue en Cloud Run

La aplicacion se construye con Next.js `standalone` y Node.js 24. El contenedor valida la configuracion con `deploy/start.mjs` y carga el servidor de produccion como usuario sin privilegios. Escucha en `0.0.0.0` y usa `PORT` (8080 por defecto). Incluye los archivos estaticos y `/api/health`, que comprueba el arranque sin consultar BigQuery. La zona horaria es `America/Santiago`.

La preparacion del repositorio no crea recursos ni publica el servicio. Los pasos siguientes se ejecutan en el proyecto GCP elegido para el despliegue.

## 1. Preparar GCP una vez

Instala Google Cloud CLI e inicia sesion con `gcloud.cmd auth login`. El proyecto de despliegue debe tener facturacion habilitada. Desde PowerShell:

```powershell
$project = 'TU_PROYECTO_GCP'
gcloud.cmd services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com bigquery.googleapis.com iamcredentials.googleapis.com drive.googleapis.com --project=$project
gcloud.cmd iam service-accounts create plan-flujo-run --display-name="Plan Flujo Financiero - Cloud Run" --project=$project
$runtimeAccount = "plan-flujo-run@$project.iam.gserviceaccount.com"
gcloud.cmd iam service-accounts create plan-flujo-data --display-name="Plan Flujo - BigQuery y Drive" --project=$project
$dataAccount = "plan-flujo-data@$project.iam.gserviceaccount.com"
$queryProject = 'forus-analitica-test-datalake'

gcloud.cmd iam service-accounts add-iam-policy-binding $dataAccount --project=$project --member="serviceAccount:$runtimeAccount" --role=roles/iam.serviceAccountTokenCreator
gcloud.cmd projects add-iam-policy-binding $queryProject --member="serviceAccount:$dataAccount" --role=roles/bigquery.jobUser
```

Separa la cuenta que despliega, la que construye y la que ejecuta la aplicacion:

| Identidad | Permisos necesarios |
| --- | --- |
| Usuario que despliega | `roles/run.sourceDeveloper` y `roles/serviceusage.serviceUsageConsumer` en el proyecto; `roles/iam.serviceAccountUser` sobre la cuenta de ejecucion. Para habilitar el acceso publico tambien necesita `run.services.setIamPolicy`, incluido en `roles/run.admin`. |
| Cuenta de Cloud Build usada por el despliegue desde codigo | `roles/run.builder` en el proyecto. Revisa la cuenta seleccionada por tu organizacion; puede ser la cuenta predeterminada de Compute Engine. |
| `plan-flujo-run` | `roles/secretmanager.secretAccessor` sobre los dos secretos; `roles/iam.serviceAccountTokenCreator` exclusivamente sobre `plan-flujo-data`. |
| `plan-flujo-data` | `roles/bigquery.jobUser` en `GOOGLE_CLOUD_PROJECT`, acceso a datos y metadatos de las tablas indicadas abajo y acceso de lector al Google Sheets de compras. |

La habilitacion inicial de APIs y la creacion de identidades requieren permisos administrativos. Si ya existen, utiliza los recursos correspondientes. Concede los siguientes permisos a **la cuenta de datos**. La lectura incluye datos y metadatos (`roles/bigquery.dataViewer` a nivel de tabla o dataset):

| Recurso actual | Acceso de la cuenta de datos |
| --- | --- |
| `forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO` | Lectura y escritura (`roles/bigquery.dataEditor` sobre esta tabla) para guardar proyecciones y cambios del tablero. |
| `forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_FLUJO_INVENTARIO_ANUAL` | Lectura y escritura (`roles/bigquery.dataEditor` sobre esta tabla) para Hoja mensual. Crear una vez con `node scripts/menus/flujo-inventario/planificacion/create-inventory-annual-table.mjs` desde Node.js 24 y una identidad con permiso de creación en `silver`. |
| `forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_FLUJO_INVENTARIO_ANUAL_VERSION` | Lectura y escritura para las versiones anuales de Hoja mensual. Crear con `node scripts/menus/flujo-inventario/planificacion/create-inventory-annual-version-table.mjs`. Conserva 12 meses por versión con autor, fecha y descripción. |
| `forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_CONSOLIDADA_TOOLBOX_CL` | Lectura de presupuestos y ventas. |
| `forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_INGRESOS_COMPRAS_F_INV` | Lectura de compras por coleccion e ingresos previstos. Esta tabla externa requiere tambien acceso al archivo de Google Sheets. |
| `forus-analitica-prod-datalake.silver.ft_cl_planificacion_erp_otb_registros` | Lectura de OTB. |
| `forus-cl-planificacion.Planificacion.ft_cl_planificacion_TB_STG_CL_TALANA_PERSONA` | Lectura y metadatos para autorizar usuarios corporativos. |
| `forus-cl-planificacion.Planificacion.ft_cl_planificacion_ROLES_MARCAS_FLUJO_INV` | Lectura, escritura y metadatos para administrar roles y marcas. Crear una vez con [sql/menus/usuarios-y-permisos/project-access.sql](../sql/menus/usuarios-y-permisos/project-access.sql) usando una identidad administradora. |

Estos recursos estan en distintos proyectos: desplegar Cloud Run en uno de ellos no otorga acceso a los demas. Algunos lectores conservan estas tablas fijas en el codigo. Cambiar `GOOGLE_CLOUD_PROJECT` cambia el proyecto que ejecuta las consultas, no mueve las fuentes. La ubicacion actual de las consultas es `us-east4`.

Cloud Run obtiene sus credenciales de la cuenta de ejecucion. `lib/compartido/bigquery-auth.ts` utiliza esa identidad para obtener tokens de la cuenta de datos con scopes `cloud-platform` y `drive.readonly`. La biblioteca renueva los tokens automaticamente. No configures `GOOGLE_APPLICATION_CREDENTIALS` ni subas claves JSON.

Las dos cuentas deben ser distintas: Google no permite generar este token temporal usando la misma cuenta como origen y destino. Consulta la [documentacion de credenciales de cuentas de servicio](https://docs.cloud.google.com/iam/docs/service-account-creds#self-impersonation).

El propietario del Google Sheets vinculado a la tabla de compras debe compartir ese archivo con `$dataAccount` como **Lector**. El rol de BigQuery por si solo no concede acceso al archivo; se requieren el permiso de Drive y los scopes correspondientes. [Requisitos oficiales de tablas externas de Drive](https://docs.cloud.google.com/bigquery/docs/query-drive-data). Si Workspace impide compartir con la cuenta de servicio, el administrador corporativo debe resolver esa restriccion antes del despliegue. Los usuarios del portal siguen iniciando sesion solo con identidad corporativa; no se usan sus credenciales personales para consultar compras.

## 2. Guardar secretos

En Secret Manager, dentro del proyecto de despliegue, crea estos secretos y agrega su primera version:

| Secreto | Contenido |
| --- | --- |
| `forus-session-secret` | Un valor aleatorio de al menos 32 caracteres, exclusivo de produccion y compartido por todas las instancias. |
| `google-client-secret` | El secreto del cliente OAuth de tipo aplicacion web. |

Puedes generar el valor de sesion localmente con `node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"`. Copialo a Secret Manager. El script referencia la version numerica `1` por defecto; no lee ni imprime el contenido de los secretos.

Concede acceso a la cuenta de ejecucion en cada secreto:

```powershell
gcloud.cmd secrets add-iam-policy-binding forus-session-secret --project=$project --member="serviceAccount:$runtimeAccount" --role=roles/secretmanager.secretAccessor
gcloud.cmd secrets add-iam-policy-binding google-client-secret --project=$project --member="serviceAccount:$runtimeAccount" --role=roles/secretmanager.secretAccessor
```

Al rotar un secreto, agrega una version y vuelve a ejecutar el script con `-SessionSecret 'forus-session-secret:2'` o `-GoogleClientSecret 'google-client-secret:2'`, segun corresponda. Cambiar el secreto de sesion invalida las sesiones anteriores.

## 3. Configurar y desplegar

Desde la raiz del repositorio:

```powershell
Copy-Item deploy/cloud-run.env.example.json deploy/cloud-run.env.json
```

Edita `deploy/cloud-run.env.json`: reemplaza `GOOGLE_CLIENT_ID` por el identificador real del cliente OAuth web y `BIGQUERY_IMPERSONATE_SERVICE_ACCOUNT` por `$dataAccount`. Revisa `GOOGLE_CLOUD_PROJECT`, que identifica el proyecto donde se ejecutan y facturan las consultas. Todos los valores deben ser textos JSON. Los secretos se inyectan desde Secret Manager; no se escriben en ese archivo. `.env.local`, caches y credenciales quedan excluidos tanto del envio a Cloud Build como del contenedor.

Comprueba primero la configuracion local, sin consultar ni modificar recursos de GCP:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/compartido/deploy-cloud-run.ps1 `
  -ProjectId $project -ServiceAccount $runtimeAccount -ValidateOnly
```

Esta validacion revisa nombres, referencias de secretos, cliente OAuth, region y la cuenta separada para Drive. No verifica permisos IAM ni que el archivo de Sheets este compartido.

Ejecuta el despliegue:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/compartido/deploy-cloud-run.ps1 `
  -ProjectId $project `
  -ServiceAccount $runtimeAccount `
  -AllowUnauthenticated
```

El script usa `gcloud run deploy --source .`: Cloud Build instala las dependencias mediante `npm ci`, construye el `Dockerfile`, publica la imagen y despliega. No necesitas Docker instalado en tu equipo ni ejecutar `npm run build` localmente para subirlo.

En la primera ejecucion, el servicio se crea privado, se obtiene su URL HTTPS y se actualizan `APP_URL` y `GOOGLE_REDIRECT_URI`. Despues, `-AllowUnauthenticated` permite llegar al login desde un navegador. La aplicacion sigue exigiendo Google corporativo, usuario activo y rol autorizado para acceder a datos. Sin ese parametro, un servicio nuevo permanece privado; uno existente conserva su politica IAM.

Valores predeterminados: servicio `plan-flujo-financiero`, region `us-east4`, 1 CPU, 1 GiB de memoria, entre 0 y 3 instancias, concurrencia de 20 y timeout de 300 segundos. Puedes cambiar el nombre, region o limite con `-ServiceName`, `-Region` y `-MaxInstances`. El escalado a cero implica un arranque en frio al volver a usar la aplicacion.

Si utilizas un dominio propio, agrega `-AppUrl 'https://finanzas.ejemplo.cl'` en cada despliegue o guarda `APP_URL` en el JSON. Configura ademas su DNS y la vinculacion HTTPS a Cloud Run. El script configura siempre el callback `/api/auth/google/callback`.

## 4. Registrar el retorno de Google y verificar

El script imprime la URL final y la redireccion OAuth. En Google Auth Platform, abre el cliente web y agrega exactamente esa redireccion autorizada:

```text
https://URL-DEL-SERVICIO/api/auth/google/callback
```

Conserva las redirecciones de desarrollo si aun las utilizas. Para Workspace, revisa tambien la audiencia y las restricciones corporativas del cliente OAuth.

Abre `https://URL-DEL-SERVICIO/api/health`: debe responder `{"status":"ok"}`. Luego abre `/login`, ingresa con una cuenta corporativa autorizada y comprueba una lectura y un guardado. El endpoint de salud solo valida que el servidor responde; los permisos de BigQuery y el flujo OAuth se comprueban con el inicio de sesion y el tablero.

Para desplegar cambios, repite el mismo comando. Si una orden de GCP falla, el script se detiene y elimina su archivo temporal de configuracion.

## Cache y comprobaciones locales

La cache en memoria y `.cache/inventory-data-v1/` pertenecen a cada instancia. En Cloud Run el disco es efimero, consume memoria y puede perderse al reiniciar o escalar. BigQuery conserva los datos guardados; la cache se reconstruye y valida sus versiones antes de reutilizar datos. No se requiere afinidad de sesion porque las cookies estan firmadas con el mismo secreto.

El ingreso desde otro portal con Google corporativo intenta SSO automaticamente usando `prompt=none`. Se conserva el mismo cliente OAuth y retorno autorizado; no se comparten cookies ni secretos de sesion entre portales. Google debe tener una sesion vigente y el consentimiento de esta aplicacion; si necesita interaccion, se muestra el acceso corporativo sin repetir el intento automaticamente. Tras verificar la identidad se consulta el usuario activo, rol y marcas en BigQuery antes de crear la sesion local. Para comprobarlo entre portales, utiliza el mismo navegador y cuenta corporativa, con el retorno OAuth de este servicio correctamente registrado.

Si Cloud Run esta protegido por IAP, el sistema valida el JWT firmado `x-goog-iap-jwt-assertion` y consulta directamente el acceso corporativo, sin iniciar un segundo OAuth dentro de la aplicacion. La audiencia se deriva de `APP_URL` y `K_SERVICE` cuando el origen tiene el formato `https://SERVICIO-NUMERO_PROYECTO.REGION.run.app`. Para un dominio propio, URL antigua o balanceador, configura `IAP_EXPECTED_AUDIENCE` con la audiencia JWT del recurso protegido; no uses el identificador OAuth de IAP como audiencia. Para el servicio nativo `plan-flujo-financiero` del proyecto numero `276495805166` en `us-east4`, corresponde `/projects/276495805166/locations/us-east4/services/plan-flujo-financiero`. Una audiencia explicita hace obligatorio el JWT en paginas y API. Mantener IAP habilitado y verificar la firma son requisitos; no basta con aceptar un encabezado de correo. Esta correccion necesita desplegar una nueva revision para surtir efecto en Cloud.

```powershell
npm.cmd run build
npm.cmd run lint
node --test lib/compartido/bigquery-auth.test.mjs deploy/runtime-config.test.mjs
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/compartido/deploy-cloud-run.test.ps1
```

Con Docker disponible puedes probar la imagen:

```powershell
docker build -t plan-flujo-financiero .
docker run --rm --env-file .env.cloud-run.local -p 8080:8080 plan-flujo-financiero
```

El archivo local de prueba debe contener las variables de produccion, incluyendo `APP_URL` HTTPS, los dos secretos y `BIGQUERY_IMPERSONATE_SERVICE_ACCOUNT`; queda excluido de Git y del contenedor. Sin configuracion valida el contenedor se detiene e indica los nombres que faltan, sin imprimir secretos. En una prueba local sin acceso al servidor de metadatos de GCP se pueden comprobar `/api/health`, `/login` y los archivos estaticos; la lectura real con la cuenta de servicio se verifica en Cloud Run.

## Diagnostico despues del despliegue

| Sintoma | Revisar |
| --- | --- |
| No inicia la revision | Variables de ejecucion, versiones habilitadas de Secret Manager y acceso de `plan-flujo-run` a los secretos. |
| `redirect_uri_mismatch` | Registrar exactamente `APP_URL/api/auth/google/callback` en el mismo cliente OAuth configurado. |
| No se valida la autorizacion corporativa | Acceso de `plan-flujo-data` a Talana y a la tabla de roles/marcas, ademas de `bigquery.jobs.create` en el proyecto de consultas. |
| `unable to impersonate` | IAM Credentials API y Token Creator de la cuenta de ejecucion sobre la cuenta de datos; ambas deben ser distintas. |
| Error de Drive en compras | Compartir el Sheets con la cuenta de datos y revisar `BIGQUERY_IMPERSONATE_SERVICE_ACCOUNT`. |
| No guarda Hoja mensual o permisos | Existencia y permisos de escritura sobre la tabla anual o de roles/marcas correspondiente. |

Verifica con una cuenta ADMINISTRADOR activa: inicio de sesion, seleccion de marca/clase, lectura del Dashboard, compras por coleccion y guardado de un plan. Verifica luego un ANALISTA COMERCIAL y comprueba que solo vea sus marcas. La preparacion local y `/api/health` no sustituyen estas comprobaciones con las identidades y permisos del entorno final.

Referencias: [despliegue desde codigo](https://docs.cloud.google.com/run/docs/deploying-source-code), [contrato del contenedor](https://docs.cloud.google.com/run/docs/container-contract), [identidad del servicio](https://docs.cloud.google.com/run/docs/securing/service-identity) y [Secret Manager en Cloud Run](https://docs.cloud.google.com/run/docs/configuring/services/secrets).
