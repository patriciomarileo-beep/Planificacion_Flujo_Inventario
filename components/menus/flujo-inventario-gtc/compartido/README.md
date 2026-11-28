# Flujo Inventario · V2

Copia independiente de los componentes alcanzables del módulo de Patricio, preparada para futuras dimensiones Colección/Género/Tipo. Planificación conserva los filtros financieros y agrega Colección, Género y Tipo mediante un catálogo propio.

- Componentes, CSS, contextos y caché del navegador propios.
- Navegación: el contenedor conserva cada árbol visitado con React Activity y pausa sus efectos cuando está oculto.
- La API de planes anuales se consulta exclusivamente con GET. El hook de V2 no expone una acción de guardado.
- Todas las peticiones de V2 pasan por un transporte que rechaza cualquier método diferente de GET y limita los destinos a los lectores existentes.
- Ediciones y simulaciones locales permitidas; ninguna persistencia desde V2.
- No cambia la autorización del servidor ni impide que un cliente distinto use las capacidades de escritura de V1.

## Dependencias compartidas

GET de histórico/opciones, presupuesto Toolbox, consolidado por marca, ventas Toolbox, versiones de caché y lectura del plan anual. Se conservan sus contratos, autenticación, cachés de servidor y controles BigQuery.

Bibliotecas puras/contratos en lib: inventory-history-filter, inventory-budget, inventory-brand-plan, inventory-history-evidence, inventory-financial-days, flujo-inventario-sales, inventory-business-plan e inventory-annual-plan (tipos). Cambiarlas posteriormente puede afectar a ambas versiones; para cambios exclusivos de V2 se debe crear una alternativa local.

## Siguiente etapa

Conectar ventas y costos históricos detallados únicamente después de validar granularidad, duplicaciones y conciliación. No distribuir presupuestos ni stock agregados artificialmente. No habilitar guardados detallados con la clave agregada Año/Marca/Clase.

## Catálogo comercial V2

GET /api/flujo-inventario-gtc/options?marca=... exige la misma autorización corporativa. Lee únicamente CLASE, COLECCION_ACTUAL, GENERO, TIPO y ANO, filtrando MARCA mediante parámetro. Agrupa combinaciones reales y conserva los años de movimiento; no filtra por el año planificado ni lee importes monetarios. TEMP_COLECCION no participa.

Límite autorizado expresamente para este nuevo catálogo: 200.000.000 bytes por consulta, con dry run obligatorio. Los límites de los endpoints anteriores permanecen intactos. La primera lectura de CATERPILLAR procesó 146.324.562 bytes y facturó 146.800.640 bytes (11-11-2026).

Caché de servidor por marca: 15 minutos, con revisión de metadatos cada 60 segundos al recibir consultas. Una modificación de la fuente invalida el resultado. Peticiones simultáneas se agrupan; cada consumidor recibe una copia. El navegador revisa cada minuto visible y al recuperar foco; Clase y los filtros inferiores se resuelven en memoria sin nuevas consultas por cada cambio. Timeout de trabajo: 20 segundos; espera de interfaz: 35 segundos. Los errores no producen categorías inventadas ni cifras financieras.

Con los tres selectores en Todos se conserva el escenario agregado. Una selección específica muestra solo la consulta comercial, oculta todos los controles y resultados financieros y conserva el árbol del escenario montado. Volver a Todos recupera las ediciones locales. Todos, valores nulos/vacíos y clasificaciones reales como NO CLASIFICADO usan identificadores distintos.
