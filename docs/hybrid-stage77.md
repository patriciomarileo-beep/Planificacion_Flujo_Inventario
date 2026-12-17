# Híbrido: precarga y ejecutor preparado, sin escrituras habilitadas

ROCKFORD/CALZADO/2026 es el contexto local autorizado. El motor, editor, fórmulas, distribuidor y tablas financieras siguen siendo los existentes. La persistencia y el registro de originales reciben Marca/Clase/Año por parámetros; no dependen de ROCKFORD. La preparación financiera respeta los años que admita el contrato vigente de V2 y rechaza los demás.

## Arranque local

Desde `Planificacion_Flujo_Inventario`, ejecutar `npm run dev` e iniciar sesión corporativa normalmente. La configuración local mantiene el selector en Modelo híbrido / ROCKFORD / CALZADO / 2026. No se inicia sesión automáticamente.

La precarga utiliza el manifiesto instalado en `.cache/hybrid-local-rockford-live/2026-12-16-8b80a42133cb2171/manifest.json`, fijado mediante las variables locales `HYBRID_LOCAL_ROCKFORD_MANIFEST` y `HYBRID_LOCAL_ROCKFORD_MANIFEST_SHA256`. Comprueba los archivos, 19 respuestas originales, once contratos nativos, SQL, parámetros, jobs terminados, unidades, contexto, revisiones y esquemas. Sólo utiliza lectores existentes. El catálogo parcial se limita al arranque local; no se instala como catálogo global.

Se comprueba la autorización corporativa y se consulta la vigencia mediante metadatos, sin SQL financiero. Si Toolbox u otra fuente cambió, la carga responde **412** y requiere una actualización autorizada; nunca presenta la captura antigua como vigente ni ejecuta SQL automáticamente. Los errores de lectura o permiso no se convierten en ausencia o cero. El modo normal de producción y la captura congelada anterior conservan sus controles.

La captura permite construir **24 hojas financieras efectivas / 288 registros**. El catálogo histórico también ofrece HOMBRE/BOTOTO y HOMBRE/SLIPPERS fuera del universo financiero efectivo; no se inventan registros para incorporarlos al guardado. MUJER/ZAPATILLA C/CANA y otras cohortes incompletas conservan sus protecciones.

Comprobación manual: General → MUJER → BOTIN → MUJER → General; modificar una venta futura compatible, Descartar y comprobar el original; modificar de nuevo, Aplicar y navegar; Restaurar y Aplicar. Royalty de General permanece en sólo lectura; Género/Tipo sin fuente siguen pendientes. GUARDAR y recuperación real siguen bloqueados con **423**.

## Ejecutor real preparado

La ruta `hybrid-plan` ahora compone el mismo coordinador, codec, transacción y recuperación con un adaptador del SDK. Está deshabilitada por defecto, antes de autenticación o I/O. Para una autorización futura requerirá todas estas opciones del servidor:

- `HYBRID_REAL_PERSISTENCE_ENABLED=true`.
- `HYBRID_REAL_PERSISTENCE_PROJECT_ID`.
- `HYBRID_REAL_PERSISTENCE_CONTEXTS`: lista JSON explícita de Marca/Clase/Año autorizados.
- `HYBRID_REAL_PERSISTENCE_MAXIMUM_BYTES_BILLED` y `HYBRID_REAL_PERSISTENCE_READ_MAXIMUM_BYTES_BILLED`: límites autorizados por separado.
- `APP_URL`: origen corporativo canónico existente; en desarrollo, usar `http://localhost:3000`.
- Originales confiables del servidor. Desde la Etapa 7.8, el recorrido normal utiliza los lectores y cachés existentes con la solicitud corporativa autenticada, sin manifiestos por marca. Los manifiestos permanecen sólo en la precarga de pruebas locales aisladas. `HYBRID_TRUSTED_SOURCE_MANIFESTS` ya no selecciona fuentes del recorrido normal.

**No habilitar estas opciones todavía.** Los importes y hashes del navegador no eligen las fuentes ni acreditan sus originales. El servidor reconstruye V2 desde las respuestas verificadas y compara el contenido financiero completo. Mantiene un original profundamente inmutable, comparte solicitudes en curso y vuelve a comprobar fuentes y autorización antes de enviar la única transacción.

Las fechas de validación se conservan en el escenario, pero no generan identidades financieras distintas. Esta proyección se aplica exclusivamente al Híbrido; no modifica el criterio del Modelo actual. Se conservan contenido, revisiones, contexto, permisos, calendario financiero, ledger, reservas, protecciones y operaciones. Los archivos de persistencia anteriores siguen decodificándose y recuperándose exactamente; una incompatibilidad con fuentes actuales conserva el guardado como sólo lectura.

El adaptador usa `jobId` explícito y etiquetas en `configuration.labels`, como requiere el SDK. No reenvía automáticamente una escritura incierta: el mismo identificador consulta el job existente. Lectura y transacción tienen límites independientes y paginación acotada.

## Primer guardado: sólo creación

La conexión real exige que los tres encabezados esperados sean nulos. No permite reemplazar ningún plan, aunque sea Híbrido. Dentro de **la misma transacción** vuelve a comprobar `COUNT(*) = 0` en las tres tablas antes de modificar nada. Un conflicto provoca rollback. Los tres niveles comparten ID, autor y fecha y se recuperan juntos.

Sólo utiliza:

- `forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_FLUJO_INVENTARIO_ANUAL`
- `forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_FLUJO_INVENTARIO_ANUAL_GENERO`
- `forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_FLUJO_INVENTARIO_ANUAL_GENERO_TIPO`

Antes de autorizar la primera ejecución faltan: verificar fuentes y permisos vigentes; presupuestar las operaciones reales necesarias; renovar la comprobación de ocupación; ejecutar la certificación de Linux/1 GiB; autorizar expresamente los límites y el guardado; comparar después la recuperación completa. Los límites usados en simulaciones no son una autorización ni una estimación de consumo real.

No se utiliza ANUAL_VERSION ni se crean tablas. No se habilita el Árbol Financiero.

## Resultado de validación de la Etapa 7.7

El 16/12/2026 se aprobaron 22 pruebas de regresión y TypeScript tanto del código principal como del arnés generado. En Next aislado, las respuestas financieras reales preservadas, con autenticación, metadatos y almacenamiento simulados, conservaron 24 hojas / 288 registros durante navegación, edición, Descartar, Aplicar, guardado simulado, recuperación y nueva edición. El recorrido no generó consultas financieras ni escrituras reales. La simulación preparó 12 registros de General, 24 de Género y 252 de Tipo, con el mismo ID de guardado. También rechazó originales manipulados, permisos insuficientes y conflictos, y revirtió un fallo parcial.

**No equivale a una comprobación vigente en el navegador habitual:** la verificación real de metadatos detectó una revisión de Toolbox incompatible con la captura preservada. El arranque normal conserva ese bloqueo 412. Actualizar las respuestas afectadas requiere una nueva autorización; no se habilitó una captura congelada de ROCKFORD ni se ejecutó SQL para resolverlo. La validación visual aislada utilizó los metadatos de la revisión capturada y no los presentó como una lectura actual.

El arnés Linux / 1 GiB quedó generado y validado estáticamente. Docker no está disponible en este equipo: no se ejecutó ni se certificó el límite de memoria de Cloud Run. Los tiempos de Next de desarrollo en Windows no son mediciones de producción.

## Archivos de esta etapa

Preparación local:

- `.env.development.local` — manifiesto local fijado por hash y ejecutor real deshabilitado; sin alterar configuración productiva.
- `app/(compartido)/page.tsx`
- `app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/local-cache/route.ts`
- `lib/compartido/hybrid-local-cache.ts`
- `lib/compartido/hybrid-local-service.ts`

Identidad financiera del Híbrido:

- `components/menus/flujo-inventario-gtc/compartido/planning-hybrid-original-content.ts`
- `components/menus/flujo-inventario-gtc/compartido/planning-hybrid-saved-identity.ts`
- `components/menus/flujo-inventario-gtc/compartido/planning-scenario-inventory-source.ts`
- `components/menus/flujo-inventario-gtc/compartido/planning-scenario-indicators-source.ts`

Persistencia y originales confiables:

- `app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/hybrid-plan/route.ts`
- `lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-bigquery.ts`
- `lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-browser-server.ts`
- `lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-endpoints.ts`
- `lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-execution.ts`
- `lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-real-service.ts`
- `lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-recovery.ts`
- `lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-save-coordinator.ts`
- `lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-server-originals.ts`
- `lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-source-registry.ts`
- `lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-storage-backend.ts`

Pruebas, arnés y documentación:

- `tests/hybrid-real-executor.test.mjs`
- `tests/rockford-stage77.test.mjs`
- `tests/fixtures/hybrid-bigquery-sdk-simulator.mjs`
- `tests/fixtures/hybrid-certification-api.mjs`
- `tests/fixtures/hybrid-certification-page.tsx.txt`
- `tests/fixtures/hybrid-certification-sdk.ts.txt`
- `tests/fixtures/rockford-preserved-cache.mjs`
- `scripts/menus/flujo-inventario-gtc/prepare-hybrid-certification.mjs`
- `scripts/menus/flujo-inventario-gtc/run-hybrid-certification.mjs`
- `docs/hybrid-linux-certification.md`
- `docs/hybrid-stage77.md`
