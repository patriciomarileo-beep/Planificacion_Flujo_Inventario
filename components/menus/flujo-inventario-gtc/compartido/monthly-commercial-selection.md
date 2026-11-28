# H4.3A.1 — Selección mensual comercial V2/2026

Se aplica exclusivamente a la planificación general V2 de 2026. No cambia V1,
2027, Colección, los niveles intermedios ni la prioridad de planes y ediciones locales.

## Contrato y selección

`lib/flujo-inventario-sales-v2.ts` toma una única decisión mensual para venta,
costo y margen: `2026E / REAL` utilizable; en su defecto `2026FR / FORECAST`
utilizable; en su defecto todos los componentes quedan pendientes con motivo.
No usa un mes de corte calendario y no toma `TY_ESTIMADO` ni presupuesto como respaldo.

Exige identidad de Marca/Clase/Año y tabla, revisión Toolbox verificable,
ejecución válida, escenario y mes sin duplicados, origen comprobado, registros
consistentes y ambas medidas numéricas sin nulos en los registros elegibles.
Para E, la venta ya filtrada por REAL se combina exclusivamente con `realCost`.
Para FR, exige únicamente origen FORECAST y ambas medidas completas.
Si E y FR tienen ejecuciones distintas, no se afirma compatibilidad: queda pendiente.
Una venta REAL explícitamente cero conserva su pareja monetaria y deja el margen
no calculable. Un mes ausente no se convierte en cero.

El control acredita presencia e integridad técnica de lo publicado. No certifica
carga operacional completa, cierre del mes ni aprobación financiera.
La procedencia conserva escenario, origen, ejecución, revisión y esta limitación.
La variación conserva su regla anterior: requiere una referencia comparable válida.

## Lectura y seguridad

La ruta existente admite `politica=real-forecast-2026` únicamente con año 2026.
El lector añade evidencia de ORIGEN_DATO solamente bajo esa opción. Las consultas
legadas permanecen idénticas. No cambia sumas, filtros ni importes monetarios.
Una caché separada evita reutilizar contratos antiguos sin esa evidencia.
Se conservan autenticación, control antes/después de revisión, dry run y
maximumBytesBilled: 300.000.000 bytes para total y 350.000.000 para detalle.
Las llamadas sin política conservan el comportamiento anterior.

Por negocio utiliza exactamente la decisión del total. Exige idéntico contexto,
ejecución, revisión y reconciliación de registros, venta y costo del desglose.
No distribuye estadísticamente cifras. Un negocio sin registros elegibles solo
puede aportar cero cuando la agrupación exhaustiva concilia con el total padre.
Un detalle incompatible queda no disponible con advertencia; el total no se altera.

## Validación reproducible

`lib/monthly-commercial.fixture.json` es una captura exclusiva de pruebas del
24-11-2026, revisión Toolbox
`d034e7bcce366d3cd1b02dfada54cc884937f09739c0a2db6ee82c2f40cf66e8`.
Ningún componente productivo importa el fixture.

Con ese corte: septiembre y octubre utilizan E/REAL; noviembre y diciembre FR/FORECAST.
Octubre: venta 1.810,453866 MM$, costo 799,399445 MM$, margen 55,845356791%.
El detalle de los cuatro negocios concilia en los doce meses. Todos los costos
seleccionados coinciden exactamente con los anteriores para la misma captura.

Las pruebas cubren fuentes incompletas/incompatibles, precedencia, cambio futuro
de noviembre/diciembre a REAL, cero registrado, ausencia, margen/variación y detalle.
La comprobación de navegador compara la aplicación actual con fuentes guardadas
antes del cambio; usa respuestas capturadas, sin consultas de navegador a BigQuery:

```powershell
node --no-warnings --test lib/flujo-inventario-sales-v2.test.mjs app/api/flujo-inventario-sales/monthly-policy.test.mjs
node --no-warnings components/flujo-inventario-genero-tipo-coleccion/monthly-commercial-selection.browser.mjs <reader.json> <legacy-replay.json> <before-folder> <capture-folder> lib/monthly-commercial.fixture.json
npm run lint -- --incremental false
git diff --check
```

La verificación real hizo dos SELECT de detalle con dry run previo, cada uno de
327.046.336 bytes estimados, dentro de 350.000.000. El primer corte fue rechazado
por el control de revisión; la repetición obtuvo revisión estable y fue aceptada.
Total procesado: 654.092.672 bytes; facturado: 654.311.424 bytes. Cero escrituras.
No demuestra la eliminación histórica de forecast por un pipeline externo.

Resultado de verificación: 1.109 pruebas aprobadas, 1 omitida y 0 fallos;
TypeScript/lint y diff check aprobados. Navegador: seis comprobaciones sobre
recuperación de octubre, desglose correcto, rechazo de detalle inconsistente,
igualdad de 2027, igualdad de MUJER/BOTIN e igualdad del detalle por Colección
con conservación de una edición al retroceder y regresar. Capturas de escritorio
y móvil generadas en la carpeta de salida del script.

Archivos de implementación: `lib/flujo-inventario-sales-v2.ts`, contratos en
`lib/flujo-inventario-sales.ts`, lector y ruta de `app/api/flujo-inventario-sales/`,
y los consumidores V2 `use-toolbox-sales.ts`, `use-sales-business-details.ts`
y `flujo-inventario-gtc-proyecciones.tsx`. Pruebas: `flujo-inventario-sales-v2.test.mjs`,
`monthly-policy.test.mjs`, el fixture y el script de navegador mencionados arriba.
