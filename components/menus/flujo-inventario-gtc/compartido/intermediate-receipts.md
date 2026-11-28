# H4.3B.1 — Ancla general e ingresos GT con cobertura explícita

## Resultado y bloqueo de datos

Se conectó el escenario efectivo de ingresos de la hoja general con las filas
intermedias, sin reproducir su cálculo. La atribución real a Género/Tipo sigue
bloqueada con los contratos actuales: no hay una referencia mensual independiente
de recepciones por Tipo. No se ha habilitado un reparto basado en ventas/costos
ni se declara terminada una proyección financiera GT.

TB_PLAN_FLUJO_INVENTARIO aporta CTO_ACUM_INGRESO por Colección y el patrón que
ya utiliza la hoja general. TB_REPORTE_ACUMULATIVO ofrece recepciones y candidatos
por Género; los contratos inspeccionados no proporcionan Tipo. TB_INVENTARIO_HISTORICO
contrasta saldos, no recepciones. Ninguna de esas granularidades certifica por sí
sola los pesos de recepción de los 25 grupos. Los ingresos GT históricos de H4.2C
son atribuciones estimadas basadas inicialmente en composición comercial y
restricciones: no son observaciones GT de recepciones de octubre–diciembre 2024/2025.

Tampoco se traslada el cero estacional de una Colección al total de un Tipo que
incluye varias Colecciones. Las ausencias comerciales de GUILLERMINA/SLIP ON no
demuestran ingresos cero. BOTA no recibe entradas para cuadrar su disponibilidad.

## Ancla efectiva y versiones

ProyeccionesFlujoInventario publica una instantánea de los importes ya preparados
en la hoja general. FlujoInventarioGtc la pasa al nivel intermedio; el adaptador
no consulta otro plan ni sustituye la elección activa del usuario. Un plan
guardado solo participa si YA es el escenario general activo, con identidad,
procedencia, ID y fecha. Un plan guardado vacío no bloquea el patrón general.

Se valida Marca/Clase/2026, mes único, unidad MMCLP, importe finito no negativo,
estado de lectura, revisión history y fecha de modificación financiera.
La fecha proviene de daysEvidence.version, metadato ya disponible en el endpoint
histórico. Se compara con sources.financial.version de H4.2C. Un cambio de revisión,
error, selección incompatible o cero producido por ausencia deja el ancla pendiente.

El ID del escenario incluye la revisión, el plan activo y los valores/ediciones.
Una edición general se recibe como importe DIRECTO del total, no se multiplica
dos veces. Al restaurar se recupera el ancla original. No se habilita edición GT.

## Reparto preparado

intermediate-receipt-distribution.ts acepta exclusivamente una composición
independiente de RECEPCIONES GT, identificada por fuente, versión, escenario
financiero, revisión de la observación, año/mes, cobertura y calidad. Actualmente
ningún lector suministra ese contrato GT; la aplicación pasa null y conserva
el presupuesto íntegro como no asignado. Las referencias GT positivas y de cero
certificado usadas en pruebas son SINTÉTICAS, no una aprobación financiera ni datos
que se utilicen en la interfaz.

Cuando un proveedor validado aporte ese contrato:
- prioriza el mismo mes de 2025 y evalúa respaldo de 2024;
- utiliza el total histórico independiente como denominador;
- mantiene null para grupos sin evidencia;
- no renormaliza los porcentajes conocidos para ocultar grupos faltantes;
- asigna un residual monetario explícito;
- reutiliza Hamilton y los helpers de dinero existentes, quantum de
  0,000000001 MM CLP, con delta de conversión expuesto;
- conserva asignado + no asignado = ancla al quantum declarado;
- distingue cero certificado, cero neto, cero de escenario y ausencia.

Se rechazan grupos repetidos/desconocidos, importes negativos, sobreasignación,
meses no comparables y versiones incompatibles. Si la referencia usa la misma
tabla financiera que el ancla, debe tener la misma versión. Si el mes ya está
en la reconstrucción observada, no se sustituye.

MUJER suma solo Tipos con importe respaldado y conserva su cobertura parcial.
Un cero de presupuesto sin referencia GT no produce automáticamente 25 ceros.

## Integración y H4.1

La presentación modifica SOLO Ingresos previstos de meses no reconstruidos.
Enero–septiembre, todos los datos de H4.3A.2, ajustes, aperturas, cierres y DF
quedan intactos. La explicación mensual y la conciliación del monto sin asignar
usan tooltips y el detalle existente. No hay controles, filas ni hoja adicional.

receiptOutflowPreparation prepara los IDs originales de H4.2, período, cierre
observado anterior cuando sea compatible, ingresos/evidencia, costo comercial
estimado, identidad de escenario y revisión. Ajustes y aperturas posteriores
sin cierre válido permanecen null. readyForH41 es false: no se ejecuta H4.1 ni
se calcula un stock futuro. Para H4.3B.2 faltan la referencia/atribución GT de
recepciones y los ajustes futuros explícitos, además de validar disponibilidad.

## Corte reproducible

Se usaron capturas/cachés existentes, no consultas nuevas. La fuente financiera
es TB_PLAN_FLUJO_INVENTARIO, versión 2026-11-20T12:17:25.686Z,
history 20f8adac0cb84fd1d1a80171e72c9fc78011ac10db45e786fe9fc4e8061e8cc6.
Coincide con la fuente financiera de la extracción H4.2 verificada el
24-11-2026 a las 09:39 Santiago. El navegador conserva Toolbox del 24-11-2026
para comprobar que la distribución comercial H4.3A.2 no cambia.

En la prueba sin plan guardado:
- octubre 2026: ingreso publicado 0, receiptsEvidence=0. No se acepta como ancla
  ni como cero certificado aunque el saldo agregado tenga estado observado;
- noviembre: ancla general 816,3080746275001 MM CLP, patrón mensual de 2025;
- diciembre: ancla general 227,55973232400004 MM CLP, patrón mensual de 2025.

Los dos últimos importes quedan íntegros sin asignar. Los 25 grupos, incluidos
MUJER/BOTIN, MUJER/BOTA y los ocho Tipos de MUJER, siguen sin ingreso futuro
atribuido. La falta de ancla de octubre no se presenta como un residual cero.
Los importes de la aplicación dependerán del escenario y revisiones activos;
las cifras de esta prueba no son constantes productivas.

## Verificación y archivos

Pruebas de ancla, importes válidos, respaldos 2024/2025, ceros certificados,
ausencia, versiones, conservación, residual, parcialidad, jerarquía, preservación
observada/comercial y preparación de H4.1. Navegador: general intacto; MUJER;
BOTIN/navegación/caché; BOTA; edición/restauración general; 2027; Colección.

Cambios: aggregate-planning-reference.ts (solo contrato opcional),
flujo-inventario-gtc-proyecciones.tsx, flujo-inventario-gtc.tsx,
intermediate-planning-sheet.tsx. Nuevos: intermediate-receipt-anchor.ts,
intermediate-receipt-distribution.ts, intermediate-receipt-presentation.ts,
intermediate-receipt-distribution.test.mjs, intermediate-receipt-history.fixture.json,
intermediate-receipts.browser.mjs y este documento.

No cambian H4.1, H4.2C, fórmulas, SQL, endpoints, límites, autenticación ni persistencia.
Cero consultas/escrituras BigQuery, sin cambio de rama, commits ni push.
