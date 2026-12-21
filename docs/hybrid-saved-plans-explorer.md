# Explorador de planificaciones guardadas

El botón del encabezado V2 abre un listado independiente de los filtros financieros.
La búsqueda, el filtro de año y las carpetas trabajan en memoria. No guardan datos.

## Autorización pendiente del listado

No activar estas opciones hasta autorizar el dry run y la lectura correspondientes:

```dotenv
HYBRID_PLAN_DIRECTORY_ENABLED=true
HYBRID_PLAN_DIRECTORY_MAXIMUM_BYTES_BILLED=33554432
```

El límite de 33.554.432 bytes es una propuesta inicial, no una autorización ni una
estimación comprobada. Debe medirse mediante un dry run autorizado. Si se supera,
no ejecutar la lectura sin autorización del límite correspondiente.

El listado y la recuperación también requieren la habilitación de lectura existente:
`HYBRID_REAL_PERSISTENCE_READS_ENABLED=true`. La recuperación mantiene su límite
`HYBRID_REAL_PERSISTENCE_READ_MAXIMUM_BYTES_BILLED`; el límite del listado no lo cambia.
No modificar `HYBRID_REAL_PERSISTENCE_ENABLED`, `EXPECTED_ID`, `CONTEXTS` ni los
límites de escritura para utilizar el explorador. Las restricciones de escritura
del piloto siguen vigentes. La configuración activa no se modifica con esta entrega.

## Consulta preparada

La fuente exacta es `HYBRID_PLAN_DIRECTORY_SQL`, exportada por
`lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-directory.ts`.
Una única consulta proyecta dimensiones, meses, ID, autor y fecha de las tres tablas
vigentes. Agrupa por contexto y clave jerárquica; cuenta hojas, meses, duplicados y
tipos sin padre. No utiliza importes, `DETALLE_JSON` ni tablas de versiones.

Parámetros tipados: `allBrands: BOOL`, `brands: ARRAY<STRING>`, obtenidos
exclusivamente de la sesión corporativa. Nunca introducir una lista del navegador.
La lectura usa `maximumBytesBilled`, el cliente existente y ninguna bolsa acumulativa.
Las revisiones se verifican antes y después; un cambio rechaza el listado sin
repetir automáticamente el SQL. La caché y las solicitudes compartidas se separan
por permisos y revisiones de las tres tablas. Los errores no equivalen a listado vacío.

## Interpretación

- Sólo Marca/Clase: una hoja mensual general consistente; no atribuye autoría a V1.
- Candidata coordinada: metadatos y estructura consistentes, aún sin certificar contenido.
- Parcial o incompatible: faltan niveles, meses o padres, hay duplicados o metadatos mezclados.

Una rama totalmente ausente no puede deducirse de estos metadatos. El recuperador
existente valida el contrato completo al seleccionar una candidata. Su formato
financiero actual admite 2026; otros años se muestran sin habilitar el árbol.

## Comprobación manual, después de autorizar las lecturas

1. Iniciar Next personalmente y entrar al módulo V2. Abrir **Planificaciones guardadas**.
2. Buscar marca/clase, elegir año y expandir carpetas: no deben provocar nuevas peticiones.
3. Usar **Ver árbol** sobre una candidata. Un borrador exige Aplicar o Descartar;
   los cambios aplicados sin guardar requieren confirmación y permanecen en memoria
   en el contexto anterior. Recuperar el mismo contexto puede sustituir su estado.
4. El GET incluye contexto e ID seleccionado. Si cambió ese ID, falla sin sustituir
   el escenario anterior. La recuperación se realiza sólo para esa planificación.
5. Se abre el Árbol Financiero existente. Elegir una hoja cambia los filtros y abre
   la cuadrícula existente en consulta, usando el archivo completo en memoria.
6. **Volver a planificaciones guardadas** regresa al explorador; su listado puede
   reutilizar la caché si permisos y revisiones continúan iguales.

El acceso de consulta no prepara fuentes financieras actuales, no habilita edición
ni escrituras y conserva las restricciones corporativas. La sesión corporativa
continúa bajo el mecanismo habitual de renovación y revocación del módulo.

## Comprobaciones aisladas

Las pruebas `tests/hybrid-plan-directory.test.mjs` usan el cargador y bloqueo de red
de `tests/fixtures/hybrid-normal-sources.mjs`. La prueba UI utiliza datos sintéticos,
lectores inertes y un navegador aislado; no inicia Next ni accede a BigQuery.

## Archivos de esta entrega

| Archivo | Añadidas | Retiradas |
|---|---:|---:|
| `.env.example` | 4 | 0 |
| `lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-directory.ts` | 111 | 0 |
| `app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/hybrid-plans/route.ts` | 13 | 0 |
| `lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-real-service.ts` | 4 | 3 |
| `lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-endpoints.ts` | 2 | 1 |
| `components/menus/flujo-inventario-gtc/compartido/planning-hybrid-plan-client.ts` | 31 | 11 |
| `components/menus/flujo-inventario-gtc/compartido/planning-scenario-runtime.ts` | 4 | 2 |
| `components/menus/flujo-inventario-gtc/compartido/planning-scenario-runtime-provider.tsx` | 9 | 2 |
| `components/menus/flujo-inventario-gtc/flujo-inventario-gtc.tsx` | 40 | 11 |
| `components/menus/flujo-inventario-gtc/compartido/planning-financial-tree-drawer.tsx` | 3 | 2 |
| `components/menus/flujo-inventario-gtc/compartido/planning-saved-plans.ts` | 17 | 0 |
| `components/menus/flujo-inventario-gtc/compartido/planning-saved-plans-drawer.tsx` | 63 | 0 |
| `components/menus/flujo-inventario-gtc/compartido/planning-saved-plans.module.css` | 34 | 0 |
| `components/menus/flujo-inventario-gtc/compartido/planning-saved-plan-sheet.tsx` | 65 | 0 |
| `docs/hybrid-saved-plans-explorer.md` | 95 | 0 |
| `tests/hybrid-plan-directory.test.mjs` | 81 | 0 |
| `tests/hybrid-plan-directory-ui.test.mjs` | 133 | 0 |
