# Etapa 7.9: carga financiera normal del Híbrido

Marca/Clase/2026, referencias 2024/2025 y presupuesto 2027 se cargan mediante los lectores y cachés existentes, sin manifiestos por marca. No cambia el motor, editor, fórmulas ni distribución. La indicación `x-planning-model` encamina las solicitudes; no acredita permisos ni concede crédito.

## Actualización selectiva

Las respuestas nativas mantienen sus dependencias por fuente y revisión. Cambiar Toolbox no exige releer Plan Flujo, stocks o recepciones. Su revisión es de tabla: no permite afirmar qué marcas cambiaron ni certificar respuestas antiguas sin comprobarlas.

El histórico observado reutiliza sus fuentes privadas compatibles y sólo estima/lee los agregados afectados. Una actualización comercial puede afectar tanto el agregado por Género/Tipo como el de negocios. Un catálogo sin cambios renueva su vigencia sin SQL. Se conservan importes, procedencia y ausencia de datos. Los fallos no se convierten en ceros.

Las lecturas concurrentes equivalentes comparten su trabajo y reserva, distinguiendo política, contexto, SQL, parámetros y revisiones. El aplicado y borrador continúan ligados a sus originales: una revisión financiera nueva produce conflicto y no sustituye silenciosamente la sesión.

## Fondo global complementario opcional

`HYBRID_FINANCIAL_BUDGET_POLICY` controla exclusivamente las lecturas de `TB_TOTAL_STOCK_TBX` y `TB_RECEPCION_TBX` del Hibrido. Los lectores comerciales habituales conservan sus controles, independientemente de esta opcion. Sin configuracion nueva se mantiene el recorrido previo; no se concede credito implicito.

Configuracion propuesta, pendiente de autorizacion expresa:

```json
{
  "id": "hybrid-global-complementary-demo",
  "directory": "RUTA_ABSOLUTA_A_UN_DIRECTORIO_NUEVO",
  "pool": {"estimatedBytes": 2000000000, "billedBytes": 2000000000, "queryBytes": 389021696}
}
```

La identidad corporativa vigente determina las marcas disponibles. El contexto completo se parametriza por Marca/Clase/2026; el stock incluye diciembre de 2025. No se necesita una lista manual de marcas. Los limites por consulta siguen siendo 389.021.696 bytes para stock y 10.485.760 para recepciones. Los campos antiguos `contexts`, `defaults` y `catalog`, si se suministran, siguen validandose; no generan reservas anticipadas por contexto.

Todos los contextos comparten un unico registro con el bloqueo exclusivo ya existente. Solo una consulta necesaria genera una reserva. Durante su ejecucion se retiene el maximo facturable calculado por el lector presupuestario; al completar se registra el consumo confirmado por BigQuery. La diferencia no utilizada deja de ocupar reserva. Un fallo sin consumo verificable conserva la reserva completa. Se mantienen estimaciones, auditoria y limites acumulados; no se reinician contadores.

Las caches compatibles y las solicitudes equivalentes se reutilizan. Los presupuestos antiguos conservan exactamente su contabilidad anterior. Un fondo con el mismo identificador pero otros limites, un formato anterior de cuotas o una revision incompatible se rechaza; el nuevo fondo requiere identificador y directorio independientes. No se incorpora vencimiento automatico. Para desactivarlo manualmente, retirar la politica y deshabilitar `V2_HYBRID_INVENTORY_DATA_READS_ENABLED`.

En produccion el registro debe existir en almacenamiento durable autorizado y compartido, con semantica de bloqueo verificada. La certificacion Linux sigue pendiente.

## Arranque controlado sin captura

Tras autorizar las lecturas, el arranque local existente puede mantener ROCKFORD/CALZADO/2026 como selección inicial sin disparar lecturas de otra marca:

1. Mantener `NEXT_PUBLIC_HYBRID_LOCAL_ROCKFORD_PREPARATION=true` como contexto inicial.
2. Configurar `NEXT_PUBLIC_HYBRID_LOCAL_NORMAL_READS=true` para usar lectores normales, sin comprobar manifiestos.
3. Configurar la política aprobada y `V2_HYBRID_INVENTORY_DATA_READS_ENABLED=true`.
4. Mantener `HYBRID_REAL_PERSISTENCE_ENABLED=false`.

Esta etapa no activa esas opciones en el entorno del usuario. Sin el nuevo opt-in, las capturas conservan su aislamiento y vigencia. Las opciones locales no se activan en producción y el modo congelado no se mezcla con lecturas normales. El catálogo parcial de una captura no sustituye el catálogo global.

## Persistencia y validación

El guardado continúa cerrado por defecto. `config/hybrid-persistence-pilot.json` limita la futura habilitación a ROCKFORD/CALZADO/2026, separado del presupuesto y motor genéricos. Se conserva la comprobación de ausencia en las tres tablas dentro de la transacción, permisos, idempotencia y concurrencia.

Las pruebas usan contextos y fuentes sintéticos: presupuesto concurrente, errores, integridad, actualización selectiva, trabajos compartidos, escenario completo y conservación de aplicado/borrador. No se ejecutan SQL, dry runs ni escrituras reales, pruebas intensivas ni servidores.

## Únicos requisitos para el primer guardado local real

1. Autorizar límites de lectura y cargar sólo las respuestas faltantes/incompatibles con fuentes vigentes, mediante sesión corporativa y arranque normal controlado de ROCKFORD.
2. Renovar ocupación y permisos de las tres tablas. Cualquier planificación existente detiene la prueba; la transacción vuelve a comprobar la ausencia.
3. Autorizar expresamente guardado y recuperación con límites propios; habilitar sólo el piloto y comparar exactamente el recuperado con el aplicado.

La certificación del despliegue Linux permanece pendiente para su puesta en producción; no se usa para afirmar rendimiento ni para impedir por sí sola una prueba local autorizada.

## Resultados y archivos de la etapa

121 pruebas distintas aprobadas: 14 de carga/presupuesto, 25 de lectores, 57 del registro presupuestario existente, 13 de originales completos/conservaci?n de sesi?n, 4 del bloqueo transaccional y 8 de aislamiento local. TypeScript sin errores. Las mediciones son pruebas funcionales acotadas, sin certificaci?n de rendimiento de producci?n.

- `.env.example`
- `app/(compartido)/page.tsx`
- `app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/accounting-margin/route.ts`
- `app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/brand-plan/route.ts`
- `app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/budget/route.ts`
- `app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/financial-history/options/route.ts`
- `app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/financial-history/route.ts`
- `app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/history/observed-reader.test.mjs`
- `app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/history/observed-reader.ts`
- `app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/history/route.ts`
- `app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/hybrid-sources/route.ts`
- `app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/local-cache/route.ts`
- `app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/options/reader.test.mjs`
- `app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/options/reader.ts`
- `app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/options/route.ts`
- `app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/receipts/route.ts`
- `app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/sales/route.ts`
- `app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/stock-composition/route.ts`
- `app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/tbx/service.ts`
- `components/menus/flujo-inventario-gtc/compartido/observed-inventory-client.ts`
- `components/menus/flujo-inventario-gtc/compartido/planning-data-cache.ts`
- `components/menus/flujo-inventario-gtc/compartido/planning-hybrid-inventory-cache.ts`
- `components/menus/flujo-inventario-gtc/compartido/read-only-request.ts`
- `components/menus/flujo-inventario-gtc/compartido/stock-opening-distribution-panel.tsx`
- `components/menus/flujo-inventario-gtc/compartido/use-collection-receipts.ts`
- `config/hybrid-persistence-pilot.json`
- `docs/hybrid-stage78.md`
- `docs/hybrid-stage79.md`
- `lib/compartido/hybrid-financial-load.ts`
- `lib/compartido/hybrid-local-mode.ts`
- `lib/compartido/inventory-bigquery.ts`
- `lib/compartido/inventory-validation-budget.ts`
- `lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-normal-sources.ts`
- `lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-real-service.ts`
- `lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-source-registry.ts`
- `scripts/menus/flujo-inventario-gtc/prepare-hybrid-certification.mjs`
- `tests/hybrid-financial-load.test.mjs`
- `tests/hybrid-normal-originals.test.mjs`
