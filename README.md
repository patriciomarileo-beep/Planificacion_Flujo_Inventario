# Plan_flujo_financiero

Aplicacion web para visualizar un resumen ejecutivo del flujo financiero de inventario desde BigQuery.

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
4. Para navegar la aplicacion sin credenciales BigQuery en local, usa `USE_MOCK_FLUJO_DATA=true`.
5. Ajusta `BIGQUERY_CACHE_TTL_SECONDS` para controlar cuanto tiempo se reutilizan consultas BigQuery sin repetir costos.

## Cache BigQuery

Las respuestas de `/api/flujo` se guardan en memoria por combinacion de filtros `marca`, `clase` y `anio`. La cache se invalida automaticamente si cambia la metadata `lastModifiedTime` de la tabla principal o de la tabla OTB, y tambien expira segun `BIGQUERY_CACHE_TTL_SECONDS`.

## Desarrollo

```bash
npm install
npm run dev
```

La app queda disponible en `http://localhost:3002`.

## Nota de seguridad

El login inicial valida que el correo termine en `@forus.cl` y crea una sesion local firmada. Para produccion conviene conectar Google Workspace/Firebase o el proveedor SSO corporativo antes de exponer la aplicacion fuera de la red interna.
