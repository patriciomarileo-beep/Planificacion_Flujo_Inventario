# Despliegue en Cloud Run

La aplicacion se construye con Next.js `standalone` y Node.js 22. El contenedor ejecuta `node server.js` como usuario sin privilegios, escucha en `0.0.0.0` y usa `PORT` (8080 por defecto). Incluye los archivos estaticos y un endpoint `/api/health` que comprueba el arranque sin consultar BigQuery. La zona horaria de ejecucion es `America/Santiago`.

## 1. Preparar GCP una vez

Instala Google Cloud CLI e inicia sesion con `gcloud.cmd auth login`. El proyecto de despliegue debe tener facturacion habilitada. Desde PowerShell:

```powershell
$project = 'TU_PROYECTO_GCP'
gcloud.cmd services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com bigquery.googleapis.com --project=$project
gcloud.cmd iam service-accounts create plan-flujo-run --display-name="Plan Flujo Financiero - Cloud Run" --project=$project
$runtimeAccount = "plan-flujo-run@$project.iam.gserviceaccount.com"
```

Separa la cuenta que despliega, la que construye y la que ejecuta la aplicacion:

| Identidad | Permisos necesarios |
| --- | --- |
| Usuario que despliega | `roles/run.sourceDeveloper` y `roles/serviceusage.serviceUsageConsumer` en el proyecto; `roles/iam.serviceAccountUser` sobre la cuenta de ejecucion. Para habilitar el acceso publico tambien necesita `run.services.setIamPolicy`, incluido en `roles/run.admin`. |
| Cuenta de Cloud Build usada por el despliegue desde codigo | `roles/run.builder` en el proyecto. Revisa la cuenta seleccionada por tu organizacion; puede ser la cuenta predeterminada de Compute Engine. |
| `plan-flujo-run` | `roles/bigquery.jobUser` en el proyecto definido por `GOOGLE_CLOUD_PROJECT`, acceso a las tablas y `roles/secretmanager.secretAccessor` sobre los dos secretos indicados abajo. |

La habilitacion inicial de APIs y la creacion de identidades requieren permisos administrativos. Si ya existen, utiliza los recursos correspondientes. Los permisos de lectura de BigQuery deben incluir datos y metadatos (`roles/bigquery.dataViewer` a nivel de tabla o dataset):

| Recurso actual | Acceso de la cuenta de ejecucion |
| --- | --- |
| `forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO` | Lectura y escritura (`roles/bigquery.dataEditor` sobre esta tabla) para guardar proyecciones y cambios del tablero. |
| `forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_FLUJO_INVENTARIO_ANUAL` | Lectura y escritura (`roles/bigquery.dataEditor` sobre esta tabla) para Hoja mensual. Crear una vez con `node scripts/create-inventory-annual-table.mjs` desde Node.js 24 y una identidad con permiso de creación en `silver`. |
| `forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_CONSOLIDADA_TOOLBOX_CL` | Lectura de presupuestos y ventas. |
| `forus-analitica-prod-datalake.silver.ft_cl_planificacion_erp_otb_registros` | Lectura de OTB. |
| `forus-cl-planificacion.Planificacion.ft_cl_planificacion_TB_STG_CL_TALANA_PERSONA` | Lectura y metadatos para autorizar usuarios corporativos. |

Estos recursos estan en distintos proyectos: desplegar Cloud Run en uno de ellos no otorga acceso a los demas. Algunos lectores conservan estas tablas fijas en el codigo. Cambiar `GOOGLE_CLOUD_PROJECT` cambia el proyecto que ejecuta las consultas, no mueve las fuentes. La ubicacion actual de las consultas es `us-east4`.

Cloud Run obtiene Application Default Credentials de su cuenta de servicio. No configures `GOOGLE_APPLICATION_CREDENTIALS` ni subas un archivo de claves JSON.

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

Edita `deploy/cloud-run.env.json`: reemplaza `GOOGLE_CLIENT_ID` por el identificador real del cliente OAuth web y revisa las variables BigQuery. Todos los valores deben ser textos JSON. El archivo contiene configuracion de ejecucion; los secretos se inyectan desde Secret Manager. `.env.local`, caches y credenciales quedan excluidos tanto del envio a Cloud Build como del contenedor.

Ejecuta el despliegue:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/deploy-cloud-run.ps1 `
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

```powershell
npm.cmd run build
npm.cmd run lint
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/deploy-cloud-run.test.ps1
```

Con Docker disponible puedes probar la imagen:

```powershell
docker build -t plan-flujo-financiero .
docker run --rm -p 8080:8080 plan-flujo-financiero
```

Sin variables de autenticacion ni ADC, esta prueba permite comprobar `/api/health`, `/login` y los archivos estaticos. El acceso a datos requiere la configuracion de produccion.

Referencias: [despliegue desde codigo](https://docs.cloud.google.com/run/docs/deploying-source-code), [contrato del contenedor](https://docs.cloud.google.com/run/docs/container-contract), [identidad del servicio](https://docs.cloud.google.com/run/docs/securing/service-identity) y [Secret Manager en Cloud Run](https://docs.cloud.google.com/run/docs/configuring/services/secrets).
