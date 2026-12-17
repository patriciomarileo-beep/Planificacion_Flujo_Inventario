# ROCKFORD/CALZADO/2026 — preparación local, Etapa 7.3

Preparado el 16/12/2026. Estado: pendiente de autorización de lecturas y verificación de revisiones/permisos; guardado y recuperación reales continúan bloqueados (423).

## Arranque

La opción `NEXT_PUBLIC_HYBRID_LOCAL_ROCKFORD_PREPARATION=true` en `.env.development.local` selecciona únicamente ROCKFORD/CALZADO/2026/Modelo híbrido y tiene prioridad sobre la captura MERRELL anterior. Sólo funciona con `NODE_ENV=development`; no cambia los valores predeterminados productivos. No cambia el presupuesto existente de CATERPILLAR ni autoriza consultas de ROCKFORD.

Cuando el usuario inicie normalmente `npm run dev` e ingrese con su identidad corporativa, verá el contexto de preparación y el aviso de paquete financiero pendiente. Esto todavía no abre las hojas con datos vigentes: se bloquea su carga de forma explícita (412), sin interpretar la falta de un paquete como registros ausentes o ceros. No hay fallback a consultas automáticas, capturas de otra marca o auditorías. Las lecturas V2 se dirigen al gateway local autenticado. El resto de módulos/modelos queda deshabilitado en este arranque controlado.

No iniciar todavía una prueba de guardado. La ruta real sigue cerrada, sin ejecutor de BigQuery. Para salir de esta preparación basta desactivar la nueva opción local; no se elimina ni se modifica el manifiesto/caché MERRELL. No utilizar otras marcas durante estas pruebas.

## Evidencias y cachés

- Ocupación ROCKFORD: comprobada el 16/12/2026 a las 09:49 de Santiago. Cero filas en cada una de las tres tablas; es una comprobación puntual, no una reserva. Una escritura futura debe volver a comprobarlo dentro de la transacción.
- Jerarquía del 10/12, probada el 14/12: General + HOMBRE/10 Tipos + MUJER/11 Tipos = 24 hojas y 288 registros. Confirmar con el catálogo vigente, sin fijar esas cantidades en el motor.
- Las claves exactas actuales no tienen respuestas nativas de ROCKFORD para ventas 2024/2025/2026, negocios 2026, margen contable, Royalty, presupuesto 2027 ni históricos `gtc-history-receipts-evidence-v2` 2024/2025/2026. Los catálogos globales existentes incluyen ROCKFORD/CALZADO; no se certifica su vigencia sin comprobar metadatos actuales. El catálogo parcial local nunca sustituirá al global.
- Las auditorías antiguas y sus agregados no son un paquete completo vigente del lector. No se instalan como originales productivos. La captura MERRELL y sus datos no se reutilizan como datos ROCKFORD.
- Se conservan sin cambios fórmulas, editor, Worker, caché de dos estados, originales inmutables, recuperación optimizada, Royalty, ledger, reservas, protecciones y comunicación jerárquica. Las pruebas de 100 aplicaciones no se repiten.

## SQL preparado y límites propuestos

Los SQL y parámetros se generaron desde las constantes/lectores vigentes sin llamadas de red. Son una propuesta, no consultas autorizadas ni estimaciones medidas de ROCKFORD. Los límites siguientes se conservan como techos individuales de los lectores para presupuestar los dry runs. Tras esos dry runs se propondrán límites facturables ajustados para las lecturas reales. Detenerse ante cualquier exceso individual/acumulado; sin reintentos.

| Consulta/lector | Techo propuesto (bytes) |
|---|---:|
| stock | 389.021.696 |
| receipts | 10.485.760 |
| financial | 100.000.000 |
| original | 100.000.000 |
| catalog | 200.000.000 |
| commercial | 250.000.000 |
| commercialBusiness | 250.000.000 |
| sales-2026 | 300.000.000 |
| business-2026 | 350.000.000 |
| sales-2025 | 300.000.000 |
| sales-2024 | 300.000.000 |
| accounting-2026 | 300.000.000 |
| royalty-2026 | 300.000.000 |
| budget-publication-2027 | 200.000.000 |
| budget-months-2027 | 200.000.000 |
| filter-catalog | 100.000.000 |
| history-2024 | 100.000.000 |
| history-2025 | 100.000.000 |
| history-2026 | 100.000.000 |

Máximo del conjunto: **3.949.507.456 bytes** para hasta 19 dry runs; cero ejecutados en esta etapa. Podrá reducirse si una caché se demuestra compatible con contexto, esquema, contenido, revisión y permisos actuales antes de consultar.

A diferencia de MERRELL, aquí faltan las tres respuestas históricas del contrato vigente (2024, 2025, 2026): por eso no basta reutilizar su lista anterior de 16 lecturas. Esas tres agregaciones contienen evidencia de ceros/nulos, composición y Días Financieros que no puede fabricarse desde el agregado de auditoría. Se mantienen los SQL existentes para evitar introducir otro contrato o parser financiero. El SQL de publicación de presupuesto es la cabecera compartida, sin importes de otras marcas; sus parámetros temporales deben resolverse expresamente al autorizar el dry run y posteriormente contra la publicación elegida.

Fuentes (prefijo común `forus-analitica-test-datalake.silver.ft_cl_planificacion_`):

- `TB_TOTAL_STOCK_TBX`: cierre anterior diciembre de 2025 y stocks 2026 con dimensiones originales.
- `TB_RECEPCION_TBX`: recepciones 2026, conservando disponibilidad, nulos, signos y alertas de escala.
- `TB_PLAN_FLUJO_INVENTARIO`: controles, apertura anterior e históricos requeridos por el motor.
- `TB_INVENTARIO_HISTORICO`: respaldo original por colección.
- `TB_TBX_VENTA_TRX_INV_ERP_CL`: catálogo jerárquico e histórico comercial/Negocio 2024–2026.
- `TB_CONSOLIDADA_TOOLBOX_CL`: selección comercial 2026, referencias 2024/2025, contabilidad, Royalty y presupuesto 2027.

No se consultan otras cinco tablas TBX, Drive, planes guardados o ANUAL_VERSION. Los lectores de producción no se han modificado ni habilitado para estas lecturas.

## Permisos corporativos

Se conserva `getSessionAccess`/`authorizeGtcRequest`, `canAccessBrand`, `canEditCompanyData` y el ámbito de identidad existente. El último resultado disponible de Pablo (`pablo.nadinic@ext.forus.cl`), del 15/12/2026 a las 16:13 de Santiago, fue ADMINISTRADOR con ámbito de marcas no restringido. Eso es evidencia anterior, no una comprobación nueva del acceso actual a ROCKFORD. El permiso de Hugo tampoco sustituye el control corporativo.

Antes de la carga, verificar la autorización vigente mediante el mecanismo existente, consultando sólo `forus-cl-planificacion.Planificacion.ft_cl_planificacion_TB_STG_CL_TALANA_PERSONA` y `forus-cl-planificacion.Planificacion.ft_cl_planificacion_ROLES_MARCAS_FLUJO_INV` por ese correo. Se preparó el mismo SQL, con dry run previo y techo separado de **50.000.000 bytes** si es necesaria una nueva lectura. No se consultó ni se modificó ningún permiso. Las seis fuentes financieras también requieren metadatos para validar esquemas/revisiones antes de reutilizar cachés; solicitar autorización de esos metadatos junto con la estimación.

## Siguiente paso autorizado por separado

1. Autorizar metadatos de las seis fuentes, comprobación corporativa si no hay autorización vigente reutilizable y hasta 19 dry runs, cada uno con su techo y máximo conjunto anterior. No autorizar todavía lecturas financieras reales.
2. Omitir únicamente los SQL cuyos paquetes completos y revisiones vigentes sean reutilizables. No ampliar consultas a otras marcas.
3. Presentar bytes estimados exactos y presupuesto facturable definitivo. Solicitar autorización de las lecturas reales imprescindibles, con presupuesto propio ROCKFORD, sin tocar CATERPILLAR.
4. Precargar resultados originales y cachés nativas compatibles con hashes/parámetros/revisiones, mediante los lectores existentes. Entonces habilitar su consumo controlado; no confundir este arranque de preparación con una hoja ya cargada.
5. Prueba breve de navegación, modificación/Aplicar/Descartar/Restaurar, comunicación y recuperación simulada. No repetir las optimizaciones ni 100 aplicaciones. El guardado real seguirá bloqueado hasta una autorización específica y las comprobaciones transaccionales.

Sigue pendiente la certificación definitiva Linux/Cloud Run con 1 GiB y del resolver real de originales. La preparación actual no certifica el ejecutor de escritura ni habilita su uso.
