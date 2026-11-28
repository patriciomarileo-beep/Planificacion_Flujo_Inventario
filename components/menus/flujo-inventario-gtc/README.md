# Flujo Inventario (Género, Tipo, Colección) · V2

Migrado desde `Plan_flujo_financiero_prototipo`, rama
`pablov2_flujo_financiero`, commit `1ecfbc2e2b458e597c9cf70e91c46c907c28db0f`.
Destino: rama `inventario_oficial_pablo` de `Planificacion_Flujo_Inventario`.

## Organización

- `flujo-inventario-gtc.tsx`: entrada, filtros y navegación jerárquica.
- `historico/`: consulta histórica.
- `planificacion/`: hoja mensual existente de once filas.
- `proyecciones/`: coordinación del escenario y sus fuentes.
- `diccionario/`: conceptos financieros.
- `compartido/`: modelos, adaptadores, componentes, estilos, fixtures y pruebas
  propios de V2. Incluye los motores técnicos anteriores para regresiones.
- `lib/menus/flujo-inventario-gtc/compartido/`: catálogo, navegación, contrato
  comercial compatible y adaptación a los permisos del proyecto destino.
- `app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/`: endpoints privados
  de lectura del módulo. Todos exponen exclusivamente `GET`.

El menú original de Patricio conserva sus componentes, servicios, URL y guardado.
El dashboard integra ambos árboles de interfaz y retiene su estado por separado.
No se copiaron credenciales, variables de entorno ni módulos de autenticación.
Los estilos permanecen en CSS Modules; una regla local conserva el contraste de
las cabeceras claras de V2 frente al color blanco de las cabeceras globales del portal.

## Contratos preservados

La planificación intermedia 2026 conserva el cierre histórico de septiembre,
proyección octubre–diciembre, política piloto de 30 días y residual explícito.
El REAL comercial de octubre no recalibra la planificación prospectiva.
Se mantienen la distribución comercial conjunta, ingresos mínimos y adicionales,
DF parciales de MUJER, celdas numéricas limpias, tooltips voluntarios apagados al
inicio y detalles de la planificación plegados.

La conexión BigQuery, la sesión corporativa, IAP, los roles y las marcas permitidas
son los del repositorio destino. Cada lectura valida la marca antes de consultar
o devolver una respuesta de caché. El catálogo reutiliza el endpoint del destino,
ya filtrado por permisos. Los analistas no reciben la opción de todas las marcas
ni la precarga especulativa de KEDS.

`createReadOnlyFetcher` conserva las URL lógicas usadas por la caché de V2 y las
traduce a `/api/flujo-inventario-gtc/...`. No cambia importes ni reparte datos.
Los lectores financieros de V2 mantienen su SQL, dry runs, presupuestos máximos
y controles de revisión. Las cachés persistentes de respuesta usan prefijos
propios `gtc-`; la infraestructura compartida de caché no se duplica.

Los modelos compartidos realmente compatibles (días financieros, evidencia,
filtros, presupuesto y planes) se importan desde sus carpetas existentes. El
selector comercial V2 se conserva separado porque su contrato difiere del
selector de Patricio. Los planes guardados pueden leerse; V2 no puede guardarlos.

## Validación local sin BigQuery

```powershell
$env:RUN_BIGQUERY_INTEGRATION = '0'
$tests = @(rg --files components lib app -g '*.test.mjs')
node --test @tests
npm.cmd run lint
npm.cmd run build
git diff --check
```

Las pruebas de paridad heredadas conservan sus expectativas financieras.
Sus referencias antiguas de V1 son exclusivamente fixtures de pruebas en
`tests/fixtures/flujo-inventario-gtc/legacy/`, sin importaciones de producción.

Los scripts `scripts/menus/flujo-inventario-gtc/verify-migration.browser.mjs`
y `verify-menu.browser.mjs` comparan componentes reales reproduciendo respuestas
capturadas. Requieren una instalación local de `esbuild`, `playwright` y Edge;
`GTC_BROWSER_TOOLCHAIN_PACKAGE` permite indicar el `package.json` de esa
instalación, sin añadir dependencias de producción.

Argumentos: captura de reconstrucción, replay comercial, repositorio de referencia,
carpeta de salida, fixture comercial mensual, captura conjunta e históricos
financieros. Para `verify-migration`, la referencia es el repositorio origen;
para `verify-menu`, una copia anterior del destino. No usan sesiones productivas
ni consultan BigQuery. Las capturas de noviembre de 2026 no son resultados actuales.

La validación real de autenticación y permisos BigQuery deberá realizarse con
la sesión autorizada del proyecto destino. La migración no modifica despliegues,
no publica cambios y no certifica aprobación financiera de los escenarios.
