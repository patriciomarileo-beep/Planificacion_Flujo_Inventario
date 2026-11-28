# Inventario objetivo y cobertura futura — H4.3B.2G.1

Capa de evaluación de solo lectura, exclusiva de las vistas intermedias V2/2026. No crea otra simulación ni modifica la grilla, las fuentes, la atribución mínima o el residual. No consulta BigQuery ni guarda resultados.

## Referencia comprobada

Se inspeccionó directamente el archivo `Flujo de Inventarios por M-C 14-15 Vestuario Mayo 5+7.xlsx`, hoja CAT:

- `PJ72`: consumo de meses posteriores, sumados completos o prorrateados con meses de 30 días. El archivo separa Retail y Wholesale; esta evaluación utiliza costo agregado GT compatible porque no dispone de esa apertura por canal.
- `PJ73`: `PJ72-PJ58`; OTB firmado respecto del inventario final proyectado.
- `PJ76`: agota virtualmente el inventario frente al costo de los siguientes meses.

No se copiaron importes del Excel, sus objetivos históricos 75/120 días, sus extensiones de horizonte ni fórmulas con referencias inválidas. Los 30 días visibles son una referencia técnica provisional centralizada en `FUTURE_INVENTORY_POLICY`. Las sensibilidades 60/90 están disponibles en la misma función, sin selectores nuevos.

## Fórmulas y precisión

`evaluateFutureInventory` recibe el cierre existente, el identificador del grupo, costos mensuales con evidencia/revisión, horizonte final explícito y días objetivo. Solamente utiliza meses posteriores al cierre. No consume nuevamente el mes del cierre ni incrementa costos con otro factor estacional.

- Objetivo = costo durante los próximos N días; un último mes parcial se prorratea sobre 30.
- OTB = objetivo − stock existente (con signo).
- Necesidad adicional = máximo entre cero y OTB.
- Exceso sobre la referencia = máximo entre cero y −OTB.
- Cobertura futura: meses completos de consumo más la fracción del mes donde se agotaría el stock.

Importes de entrada: precisión de 1e-9 MMCLP mediante BigInt. Los prorrateos y diferencias conservan un numerador entero y denominador común `30 × 1e9`; no se redondean al quantum de entrada. `value` sirve para presentación; numerador/denominador conservan la fracción exacta. Solo se redondea al formatear la pantalla. La cobertura fraccionaria se calcula sin redondeos intermedios.

## Estados

- `exact`: agotamiento dentro del horizonte conocido (incluye stock cero ante costo futuro positivo).
- `at-least`: el stock cubre todo el horizonte conocido. Incluso si coincide exactamente con el último costo, se informa un mínimo demostrado; no se presupone la demanda siguiente.
- `insufficient-data`: mes ausente, costo desconocido, error de fuente, duplicidad o evidencia/revisión incompatible. Nunca se convierten en cero.
- `insufficient-horizon`: se requieren meses posteriores al límite explícito. No usa el modelo 2027 aunque se reciban accidentalmente filas de ese año.
- `invalid-stock` / `not-evaluable`: stock negativo, trayectoria inviable, dato no numérico o contexto incompatible. No aplica clamp.

Un costo cero solo permite avanzar el período sin consumo cuando existe evidencia explícita `certified-zero` y una referencia de certificación. El contrato comercial proyectado vigente no incorpora tal certificación: un cero proyectado sin respaldo queda pendiente. No se reutiliza `source-zero-provisional` como cero certificado futuro. El stock cero con costo positivo sí es evaluable.

El objetivo y la cobertura tienen estados separados: puede existir objetivo de 30 días, aunque la cobertura total sea únicamente una cota mínima o un mes más lejano sea desconocido.

## Integración y universo

`intermediateInventoryTargets` lee el snapshot ya validado, la distribución comercial prospectiva y la reposición mínima de la misma revisión. Comprueba identidades, continuidad, costos coincidentes y corte septiembre. No ejecuta los motores nuevamente. Utiliza el cierre histórico existente de septiembre y los cierres existentes de octubre–diciembre.

Un Tipo entra al conjunto evaluable si tiene pareja venta/costo compatible y trayectoria financiera viable en los tres meses proyectados. Para Género se usa un conjunto fijo: los mismos Tipos para todos los cierres y costos futuros. Se suman importes antes de calcular; nunca se promedian coberturas ni Días Financieros. Los excluidos se explican con el primer mes que impide una trayectoria completa.

Con las capturas de regresión del 24-11-2026: 19/25 grupos evaluables; MUJER es **SUBTOTAL PARCIAL 6/8**, excluyendo GUILLERMINA y SLIP ON. La evaluación de septiembre usa el stock de esos mismos seis, no el total de ocho. No desbloquea los DF agregados existentes. UNISEX/ZAPATO mantiene la advertencia de confianza baja.

Horizontes válidos: septiembre 30/60/90; octubre 30/60; noviembre 30; diciembre ninguno. No inventa costos 2027 ni cambia el corte cuando llega un nuevo REAL comercial de octubre. Identifica las revisiones, pero no agrega una instantánea persistente entre recargas.

## Interpretación y siguiente paso

Una necesidad adicional es una posición al cierre: no es ingreso asignado ni orden de compra. No debe sumarse entre cierres consecutivos. También puede solaparse con ingresos mínimos ya previstos para meses posteriores: la cobertura compara el stock al cierre, sin anticipar esas recepciones. H4.3B.2G.2 deberá descontar entradas ya comprometidas y evitar duplicación antes de atribuir cualquier residual.

Pendientes con Luis: política de días por grupo/canal, aprobación del stock atribuido y de la demanda condicional, tratamiento de los grupos sin referencia, reglas de prioridad y topes, oportunidad de entrega y alcance del residual financiero. Este hito no toma esas decisiones.

## Verificación

Pruebas puras y de adaptación en `future-inventory-target.test.mjs` e `intermediate-inventory-target.test.mjs`. Cubren 30/60/75/90 días, cero certificado vs desconocido, negativos, fracciones, horizonte limitado, versiones, universo parcial, stock inmutable y regresión exacta de los mínimos y residual.

`inventory-target-summary.browser.mjs` reproduce el recorrido con respuestas capturadas. Compara todas las celdas y procedencias de la grilla anterior y posterior; verifica MUJER, BOTIN, BOTA, UNISEX/ZAPATO, un grupo pendiente, navegación, móvil, 2027 y Colección. Solo intercepta lecturas GET: no usa capturas como datos productivos ni hace consultas BigQuery.

Evidencias de Excel, resultados detallados, sensibilidades, CSV y capturas se entregan fuera del repositorio. Para los mismos insumos se conservan: BOTIN diciembre 491,409804251; BOTA diciembre 0; mínimos trimestrales 13,718194222; residual total 1.621,658830408 MM$.
