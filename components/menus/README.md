# Código por menú

Cada menú tiene su propia carpeta. Los nombres usan minúsculas y guiones, sin espacios ni tildes, para mantener rutas fáciles de importar.

```text
components/
├── compartido/dashboard-shell.tsx      Navegación principal y sesión
└── menus/
    ├── flujo-inventario/
    │   ├── flujo-inventario.tsx         Filtros y selección de submenú
    │   ├── planificacion/              Hoja mensual y edición
    │   ├── reporteria/                 Tablas y resúmenes de consulta
    │   ├── diccionario/                Conceptos, fórmulas y criterios
    │   └── compartido/                 Datos, cálculos, gráficos y estilos comunes
    ├── usuarios-y-permisos/            Administración de usuarios
    └── resumen-ejecutivo/              Resumen financiero por temporada
```

## Archivos de entrada

| Menú o submenú | Archivo principal | Archivos relacionados |
| --- | --- | --- |
| Flujo Inventario | `flujo-inventario/flujo-inventario.tsx` | Navegación entre submenús y filtros de marca, clase y año. |
| Planificación | `flujo-inventario/planificacion/flujo-inventario-planificacion.tsx` | `monthly-planning-grid.tsx`, `planning-cell.tsx`, navegación de teclado y filas de referencia. |
| Reportería | `flujo-inventario/reporteria/flujo-inventario-dashboard.tsx` | `dashboard-*.tsx`, modelos de resúmenes comerciales, financieros, costos y compras por colección. |
| Diccionario | `flujo-inventario/diccionario/flujo-inventario-detalle-financiero.tsx` | Definiciones, interpretación y ejemplos de cada indicador. |
| Usuarios y permisos | `usuarios-y-permisos/user-administration.tsx` | Estilos en `user-administration.module.css`. |
| Resumen ejecutivo | `resumen-ejecutivo/resumen-ejecutivo.tsx` | Consulta, filtros, indicadores y edición de OTB y tipo de cambio. Disponible mediante `?modulo=resumen`; su botón continúa deshabilitado en la definición del menú principal. |

## Archivos compartidos de Flujo Inventario

`flujo-inventario/compartido/` contiene lo que utilizan varios submenús:

- `flujo-inventario-proyecciones.tsx`: coordina fuentes, escenarios y las vistas de Planificación y Reportería.
- `flujo-inventario.module.css`: estilos comunes y adaptación a distintos tamaños de pantalla.
- La tipografía Arial, los valores financieros de 15 px y los colores base de tablas se definen con variables en `app/(compartido)/globals.css`. Las tablas de Reportería y los detalles desplegados de los gráficos comparten en `flujo-inventario.module.css` la presentación de Hoja Mensual, independientemente del ancho de pantalla.
- `planning-data-cache.ts`, `planning-preload.ts` y `use-planning-filters-ready.ts`: reutilización de datos y espera de cambios de filtros.
- `receipt-collection-rows.ts`: filas de ingresos por colección compartidas entre Planificación y el consolidado. La edición y la preparación del detalle para guardar permanecen en `planificacion/`.
- `use-*.ts`: lecturas y estado de las fuentes de datos comunes.
- `brand-commercial-plan.ts` y `use-brand-annual-plans.ts`: consolidan las ventas y referencias de los planes guardados por clase para la opción TODAS; las clases sin plan conservan sus importes de Toolbox. La variación se calcula sobre las sumas monetarias, sin promediar porcentajes.
- `planning-financial-days.ts`: calcula Días Financieros y despeja Ingresos previstos al editar los días de un mes habilitado. H1 promedia enero–junio, H2 julio–diciembre y Total anual los doce meses, sin redondeo previo, también en las referencias de otros años. Los objetivos que requieren ingresos negativos se rechazan; el guardado conserva los ingresos y el indicador recalculados.
- Ingresos utiliza `CTO_ACUM_INGRESO` cuando tiene registros no nulos y distintos de cero. Para una marca, clase y año sin plan anual guardado, si no hay ese dato utilizable, usa la suma mensual de `Ingreso` de `TB_REPORTE_ACUMULATIVO_E` en MM CLP, incluidos los ceros; si tampoco está disponible, conserva el respaldo de compras existente. La selección se hace por clase antes de consolidar. El detalle por colección muestra la referencia de inventario o, cuando no está disponible, la del reporte; puede diferir del plan guardado.
- `monthly-plan-versions.tsx` en Planificación guarda copias de los 12 meses de la hoja en la tabla anual de versiones, con descripción, autor autenticado y fecha. Consulta las últimas 50 versiones por año, marca y clase; utiliza el mismo cálculo y validación que el guardado de la hoja.
- `monthly-plan-version-browser.tsx`, `use-monthly-plan-version-selection.ts` y `monthly-plan-version-grid.ts` permiten seleccionar versiones desde Hoja mensual. La consulta se limita al año, marca y clase activos y muestra los valores guardados en modo de solo lectura. La hoja actual conserva sus ediciones al consultar una versión y volver. La acción Recuperar para editar carga una copia de la versión como borrador; GUARDAR actualiza el forecast principal y GUARDAR VERSIÓN crea otra copia sin modificar la original. Los datos REAL actuales mantienen prioridad.
- `projection-model.ts`, `scenario-year.ts`, `monthly-sheet-commercial-data.ts` y los modelos de indicadores: cálculos reutilizados por las vistas.
- `planning-charts.tsx`, `stock-comparison-chart.tsx` y `planning-display.tsx`: gráficos y formato compartido de valores.

Las pruebas `*.test.mjs` se ubican junto al código que verifican. Las pruebas que abarcan varios submenús están junto a la vista principal que ejercitan o en `compartido/`.

Reportería permite descargar una presentación PowerPoint mediante `reporting-presentation-download.tsx`. `reporting-presentation-model.ts` captura los filtros, la colección, el período y los valores visibles; `reporting-presentation.ts` genera las diapositivas con la firma de Planificación Financiera Forus. La lámina final, en `reporting-presentation-overview.ts`, reúne Visión anual, compras por clase (TTL, Aprobado y A pedir), días financieros y rotación, junto con los gráficos de stock y días financieros. Estos gráficos comparten las coordenadas de `comparisonChartLayout` con la web y conservan columnas superpuestas, colores y etiquetas de ambos años como objetos editables. Si hay más de ocho clases o sus nombres exceden el espacio disponible, la lámina final presenta el consolidado; las láminas de compras conservan todo el detalle mensual por clase. La generación se realiza en el navegador y no inicia consultas adicionales a BigQuery. PptxGenJS se carga al descargar; su adaptación de Webpack se limita al cliente y a sus importaciones de Node. El override de `image-size` en `package.json` mantiene una versión corregida de esa dependencia transitiva (CVE-2025-71329 y CVE-2025-71330).

## Rutas y servicios del servidor

La organización por menú también se aplica a `lib/`, `app/api/`, `types/`, `scripts/` y `sql/`. Los componentes consultan las rutas de `app/api/`. Los grupos de Next.js escritos entre paréntesis organizan los archivos y conservan las URL públicas: por ejemplo, `app/api/(usuarios-y-permisos)/admin/users/route.ts` responde en `/api/admin/users`.

| Menú | Carpeta de las API | Servicios y modelos |
| --- | --- | --- |
| Flujo Inventario | `app/api/(flujo-inventario)/` | `lib/menus/flujo-inventario/` |
| Planificación | `app/api/(flujo-inventario)/(planificacion)/` | `lib/menus/flujo-inventario/planificacion/`: margen contable y edición de negocios. |
| Reportería | `app/api/(flujo-inventario)/(reporteria)/` | `lib/menus/flujo-inventario/reporteria/`: compras por colección. |
| Fuentes comunes de Flujo Inventario | `app/api/(flujo-inventario)/(compartido)/` | `lib/menus/flujo-inventario/compartido/`: histórico, Toolbox, ingresos, planes guardados y caché. |
| Usuarios y permisos | `app/api/(usuarios-y-permisos)/admin/users/` | `lib/menus/usuarios-y-permisos/`: asignaciones de roles y marcas. |
| Resumen ejecutivo | `app/api/(resumen-ejecutivo)/`: `flujo` y `proyecciones` | `lib/menus/resumen-ejecutivo/bigquery.ts`, con tipos en `types/menus/resumen-ejecutivo.ts`. |
| Sesión y servicios comunes | `app/api/(compartido)/`: `auth/` y `health/` | `lib/compartido/`: autenticación, autorización corporativa, conexión BigQuery y formato. |

Diccionario reutiliza las fórmulas de los modelos comunes; no necesita una API propia. Las consultas de planes anuales guardados se comparten entre Planificación y Reportería.

## Scripts, SQL y recursos comunes

| Función | Ubicación |
| --- | --- |
| Crear o verificar la tabla de Hoja mensual | `scripts/menus/flujo-inventario/planificacion/create-inventory-annual-table.mjs` |
| Crear las tablas de colecciones de Hoja mensual y versiones | `scripts/menus/flujo-inventario/planificacion/create-inventory-annual-collection-table.mjs` y `create-inventory-annual-version-collection-table.mjs` |
| Crear la tabla de roles y marcas | `sql/menus/usuarios-y-permisos/project-access.sql` |
| Despliegue y su prueba sin acceso a GCP | `scripts/compartido/deploy-cloud-run.ps1` y `deploy-cloud-run.test.ps1` |
| Cabecera y navegación | `components/compartido/dashboard-shell.tsx` |
| Entrada, login y estilos globales | `app/(compartido)/` |
| Logotipo del portal | `public/compartido/images/forus-logo.jpg` |
| Arranque de producción y configuración Cloud Run | `deploy/` |

`app/layout.tsx`, los iconos, `Dockerfile`, `package.json`, `tsconfig.json` y `next.config.ts` son elementos globales. Permanecen en las ubicaciones que usa el framework o la infraestructura.

## Agregar o modificar archivos

1. Coloca los archivos exclusivos de un menú o submenú en su carpeta correspondiente dentro de `components/menus/`, `lib/menus/`, `types/menus/`, `scripts/menus/` o `sql/menus/`, según su función.
2. Coloca las API en el grupo `(nombre-del-menu)` correspondiente y el código reutilizado en `compartido/`, con una sola implementación. Los archivos utilizados por varios menús principales van en las carpetas globales `compartido/`.
3. Conserva las pruebas junto al archivo correspondiente y actualiza las importaciones al mover archivos.
4. Mantén `dashboard-shell.tsx` centrado en navegación, cabecera y sesión; la lógica de cada menú pertenece a su carpeta.

Para verificar los tipos y ejecutar las pruebas de componentes, servicios, API y arranque desde la raíz, en PowerShell:

```powershell
npm.cmd run lint
$menuTests = @(rg --files components lib app deploy -g '*.test.mjs')
node --test @menuTests
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/compartido/deploy-cloud-run.test.ps1
```

La prueba de navegación con teclado utiliza Chrome o Edge instalado en el equipo.
