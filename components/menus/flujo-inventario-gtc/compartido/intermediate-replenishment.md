# H4.3B.2C — Reposición financiera simulada, V2/2026

## Contrato y alcance

Se añade una simulación conjunta de los meses no reconstruidos de octubre–diciembre. La hoja intermedia recibe el cierre observado válido más reciente de H4.2C, la distribución comercial efectiva de H4.3A.2 y el ancla de ingresos general de H4.3B.1. No exige Colección, no consulta fuentes adicionales, no persiste planes ni usa fixtures en producción. No cambian H4.1, H4.2C, la selección REAL/FORECAST, los importes comerciales, el plan general, V1, Colección ni 2027.

El límite inicial del horizonte se obtiene de los meses reconstruidos; septiembre no se fija como último mes real. Si octubre ya está observado, se conserva y no se aplica un ingreso hipotético a ese mes. Se requiere continuidad histórica hasta al menos el inicio del horizonte Q4.

`intermediate-replenishment.ts` valida el snapshot mediante `validateObservedPlanningSnapshot`, la revisión comercial vinculada, la identidad de cada GT y la conservación del costo distribuido. La caducidad se respeta en ejecución. La opción `now` existe para reproducir capturas en pruebas, no para sustituir revisiones productivas. Las anclas generales se validan por Marca/Clase/2026, unidad, revisión financiera, estado y origen utilizable. Una fuente ausente o incompatible no se transforma en cero.

## Escenarios

- **O2 inicial:** ingresos mínimos hipotéticos de octubre = suma de déficits conocidos del mes. No representa un ancla de BigQuery ni una recepción confirmada. Para noviembre/diciembre se conserva el presupuesto general y se atribuye solo lo necesario para los grupos con trayectoria válida.
- **O1:** octubre tiene ingreso cero SUPUESTO. Un cierre candidato negativo produce `infeasible`, faltante explícito y cierre válido null. Los meses posteriores quedan bloqueados; noviembre no repara retroactivamente octubre. El saldo candidato se conserva para explicar la inviabilidad, sin clamp.
- En ambos, los ajustes futuros se suponen explícitamente en cero y las entradas se consideran disponibles antes del consumo mensual. No se certifica disponibilidad intramensual.

Stock final candidato = apertura válida anterior + ingreso simulado + ajuste supuesto − costo previsto. Solo un candidato no negativo se publica como stock final válido. No se alteran costos ni se inventan ajustes o entradas adicionales.

## Atribución y residual

Necesidad mínima de cada grupo = max(0, costo mensual − apertura disponible). Se atiende conjuntamente todo el universo compatible, sin optimizaciones independientes por Tipo/Género. Si el presupuesto es insuficiente, Hamilton distribuye el recurso entre déficits, proporcionalmente a sus necesidades y con desempate por identidad GT. Los faltantes permanecen explícitos.

La conservación es exacta al quantum existente de 0,000000001 MM$: ingreso asignado + residual = presupuesto mensual. Se reutilizan `inventoryUnits`, `inventoryMoney`, `inventoryApportion` y `quantizeInventorySource`; el delta FLOAT64 se informa. El residual permanece como ingreso financiero planificado sin atribución, no ahorro ni reducción del plan general.

La caché incluye contexto, corte y revisiones, distribución comercial, ancla y escenario; no incluye el Género/Tipo visitado. Abrir opciones, cambiar O1/O2 o navegar no genera consultas nuevas. No hay guardado ni propagación de importes a otros niveles.

## Cobertura adicional

Existe una comparación opcional de 30 días, inicialmente desactivada. Reutiliza el costo proyectado del mes siguiente, después de cubrir mínimos. No prolonga diciembre a 2027 y no adopta una política financiera aprobada. Si falta ese horizonte, se aplica solo el mínimo y se informa que el objetivo no pudo evaluarse. El presupuesto hipotético de octubre permanece el correspondiente a O1/O2; la comparación no inventa otro presupuesto para cumplir 30 días.

No se incorporan 60/90 días ni anticipación multimensual de ingresos en esta primera implementación. Si se añaden después, deben conservar las fechas límite y no asumir traslado físico entre Tipos. H4.1 no se utiliza para quitar costos de un Tipo y hacer cuadrar otro.

## Presentación

`intermediate-replenishment-presentation.ts` conecta exclusivamente las filas financieras futuras en `MonthlyPlanningGrid`; conserva las once filas, el histórico enero–septiembre del corte, H1, las filas comerciales y su procedencia.

O2 se identifica como simulación hipotética en el encabezado y puede compararse con O1. Las elecciones se mantienen localmente por contexto y revisiones, aisladas de los borradores financieros existentes. Los importes nuevos son de solo lectura. El residual conjunto es visible y se detalla bajo Procedencia y conciliación.

Cada Género agrega los Tipos con trayectoria válida como **SUBTOTAL PARCIAL** si otros están pendientes o son inviables. Los Tipos con costos conocidos pero sin cierre válido no se suman al subtotal financiero. La fila comercial original puede tener otro alcance: los tooltips declaran el costo del subconjunto financiero y preservan el costo comercial original; no se presenta una falsa conciliación entre cohortes diferentes. No se muestra ese subtotal como total completo del Género.

DF futuros reutilizan `calculatePlanningFinancialDays` sin modificar su fórmula. Exigen costos enero–mes, indicador histórico compatible y trayectoria completa del mismo alcance. BOTIN puede calcularlos; BOTA puede obtener cero con cierre válido cero. MUJER permanece sin DF futuro cuando el stock es un subtotal financiero de seis Tipos y los costos no representan ese mismo universo completo. No se promedian DF individuales. Días Cobertura y GMROI no cambian.

## Reproducción y resultados del corte

Las pruebas reutilizan exclusivamente capturas verificadas del 24-11-2026: stock/ERP 09:39 Santiago, Toolbox 11:02. La aplicación sigue leyendo sus contratos habituales; no importa archivos fixture. No se codifican cifras por producto.

En la captura hay 25 grupos, 18 con tres costos proyectados, 13 sin necesidad mínima de entradas y 5 con necesidad. O2 atribuye en octubre 1,530676550 MM$ hipotéticos; en noviembre 3,173686644 y en diciembre 3,136111810. Los residuales posteriores son 813,134387984 y 224,423620514 MM$. Los siete grupos con demanda incompleta conservan sus pendientes.

BOTIN cierra octubre/noviembre/diciembre en 564,061468948 / 540,176772656 / 506,551434736 MM$. BOTA recibe únicamente su costo mínimo de cada mes y cierra en cero. O1 identifica el déficit de octubre y bloquea la continuidad de BOTA, HOMBRE/SANDALIA y HOMBRE/ZAPATO, sin conservar la recuperación algebraica tardía utilizada solo como diagnóstico en H4.3B.2B.

Pruebas: `node --test components/flujo-inventario-genero-tipo-coleccion/intermediate-replenishment.test.mjs`. La comprobación de navegador `intermediate-replenishment.browser.mjs` usa capturas explícitas y bloquea métodos distintos de GET; compara general/histórico/Colección/2027, escenarios, navegación, edición/restauración general, subtotales, pendientes y móvil. El script requiere las rutas de capturas y una copia de los componentes anteriores a este hito, como los otros scripts de navegador existentes.
