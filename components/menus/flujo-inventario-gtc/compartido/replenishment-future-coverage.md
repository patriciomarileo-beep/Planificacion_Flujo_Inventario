# Reposición con cobertura futura — H4.3B.2G.2

Política provisional `future-coverage`, dentro de `simulateJointReplenishment`. No es otro motor financiero. Solo se utiliza automáticamente en las vistas intermedias V2/2026. Corte histórico septiembre; costos prospectivos octubre–diciembre, sin REAL de octubre ni extensión a 2027. No hay selectores nuevos, consultas adicionales ni persistencia.

## Línea base y revisiones

La invocación anterior, sin `allocationPolicy`, conserva exactamente el escenario mínimo H4.3B.2F. También se conservan los modos técnicos O1/O2 y sus comparaciones anteriores. La nueva invocación usa `allocationPolicy: 'future-coverage'` y la referencia centralizada de `FUTURE_INVENTORY_POLICY` (30 días). La revisión añade `COVERAGE_REPLENISHMENT_POLICY`; la caché diferencia ambas políticas y nunca utiliza Género/Tipo como clave de asignación. La hoja muestra una propuesta automática única.

## Cálculo cronológico

Para cada mes y grupo con trayectoria válida:

1. Arrastrar el cierre válido anterior como apertura; no transferir stock entre grupos.
2. Mínimo necesario = máximo(0, costo del mes − apertura). Los ajustes futuros siguen siendo cero supuestos.
3. Asignar el presupuesto del mes a los mínimos. Si es insuficiente, prorratear según déficit mínimo; no asignar cobertura adicional mientras haya mínimos evitables sin atender.
4. Calcular cierre preliminar con el mínimo efectivamente atribuido.
5. Invocar `evaluateFutureInventory` sobre ese cierre y los costos posteriores. Para este piloto, el objetivo de 30 días coincide con el costo del mes siguiente. No duplica la estacionalidad ni usa participación de ventas como necesidad.
6. Necesidad adicional = máximo(0, objetivo − cierre preliminar). Atribuir como máximo el remanente del presupuesto y la necesidad justificada.
7. Recalcular cierre final. Ese stock reduce el mínimo del mes siguiente. Nunca se suman OTB de cierres sucesivos ni se conservan automáticamente mínimos calculados antes del anticipo.

Si compiten necesidades, se prorratean con Hamilton en quanta exactos de 1e-9 MMCLP; los empates se resuelven por ID ordinal. Se aplica primero a mínimos y luego a adicionales. No hay pesos ni prioridades por nombre de producto.

## Conservación y faltantes

Por mes, exactamente y antes de redondear:

`presupuesto = mínimo atribuido + adicional atribuido + residual`

`recepción del grupo = mínimo atribuido + adicional atribuido`

`cierre = apertura + recepción − costo`

La tolerancia de asignación es cero al quantum del modelo. La conversión FLOAT64 del ancla conserva su cuantización auditada previa. No se transfiere presupuesto entre meses; el residual pertenece a su mes y no es inventario físico. Los cierres candidatos negativos se diagnostican con faltante; el cierre válido permanece null y la trayectoria posterior queda bloqueada, sin clamp ni recuperación retroactiva.

## Elegibilidad y evidencia

La cobertura adicional requiere pareja venta/costo compatible en los tres meses y continuidad financiera válida. Los 19 grupos completos del fixture son evaluables; los otros seis permanecen visibles y no reciben adicionales. Un costo actual conocido puede permitir un mínimo aunque falte un mes futuro; eso no habilita cobertura adicional ni una trayectoria completa.

El cero de costo futuro necesita `costEvidence` explícita, referencia de certificación y revisión coincidente. Ni ausencia de registros ni cero proyectado simple certifican ausencia de demanda. Ese campo opcional no modifica lectores ni SQL ni convierte datos actuales en ceros observados. Las pruebas de certificación utilizan casos sintéticos explícitos.

UNISEX/ZAPATO participa con sus controles comerciales existentes, pero conserva confianza baja y se informan separadamente mínimos y adicionales. MUJER mantiene el mismo subconjunto financiero 6/8; no se desbloquean DF agregados mezclando ocho costos con seis stocks.

## Diciembre

El objetivo posterior al cierre diciembre queda pendiente: no hay costos 2027 integrados. En diciembre solo se asignan mínimos realmente necesarios después del arrastre. Puede existir stock positivo al finalizar el año y no se califica como sobreinventario sin horizonte adicional. El residual de diciembre tampoco se distribuye por obligación.

## Presentación

El panel de ingresos diferencia ingreso general, mínimo, adicional y residual, conservando total y porcentaje atribuido. El panel de objetivo evalúa los nuevos cierres, recalcula OTB y necesidad restante. La grilla conserva once filas; sus DF individuales reutilizan la fórmula acumulada vigente con el nuevo stock. Enero–septiembre, ventas/costos, H1, anclas generales, V1, 2027, Colección y hoja general permanecen intactos.

## Regresión del corte de referencia

Con capturas verificadas del 24-11-2026, sin consultas nuevas:

- Octubre: mínimo 3,836045696; adicional 4,744943718; residual 582,928228264 MM$.
- Noviembre: mínimo 0; adicional 5,137204808; residual 811,170869820 MM$.
- Diciembre: mínimo 0; adicional 0; residual 227,559732324 MM$.
- Total atribuido trimestral: 13,718194222 MM$, igual al mínimo anterior para el horizonte conocido. Se anticipa consumo, sin duplicarlo. El residual trimestral conserva 1.621,658830408 MM$, repartido de otra manera entre meses.
- BOTIN no recibe entradas y mantiene el cierre diciembre 491,409804251 MM$.
- BOTA: octubre recibe 1,259455444 de mínimo y 0,883405010 de cobertura; noviembre recibe 0 de mínimo y 0,392738605 de cobertura; diciembre no necesita entrada. Cierres: 0,883405010; 0,392738605; 0.

Son referencias de regresión, no constantes ni datos actuales inyectados en la aplicación. Las revisiones y fuentes permanecen identificadas; el corte lógico no crea una instantánea inmutable entre recargas.

## Revisión de negocio pendiente

La política de 30 días es un piloto técnico. Luis debe confirmar objetivos, prioridades, suficiencia del stock atribuido y de las anclas históricas, restricciones y plazos de recepción, tratamiento de los grupos incompletos y aceptación de UNISEX/ZAPATO. Todas las atribuciones futuras son propuestas estadísticas, no recepciones confirmadas. Para evaluar enero debe existir demanda futura 2027 compatible por GT, junto con su cobertura y revisión; no se reutiliza silenciosamente otro módulo.
