# Hito 4.1 — Distribución restringida de salidas (experimental)

Implementación pura y desacoplada: constrained-outflow-model.ts.
No está importada por la hoja, los motores 2026/2027, la navegación ni las APIs.

## Alcance y entradas

distributeConstrainedOutflow(input) reparte **salidas a costo proyectadas al nivel de detalle** entre grupos hermanos arbitrarios.
No transfiere mercadería, no cambia ventas observadas y no convierte una estimación en inventario físico certificado.

Se exige:

- context: poolKey (total padre y universo compatible), scenarioKey, sourceRevision (firma de todas las fuentes) y unit.
- period: año y mes, sin reglas de meses históricos o futuros hardcodeadas.
- amountDecimals: 0–9 decimales en la unidad escogida. En MM CLP, 6 decimales representan un peso.
- totalOutflow: salida total del padre, sin reducirla por insuficiencia.
- detailEvidence = 'projected': corresponde al **detalle que se distribuye**, aunque el agregado padre sea observado.
  'observed' se rechaza y 'unknown' mantiene el cálculo incompleto.
- Grupos con identificador único, el mismo poolKey, apertura, ingresos, ajustes, peso y eligible explícito.
  eligible es una decisión comercial de compatibilidad, no una inferencia del algoritmo.
- Pesos como fracciones de 0 a 1, hasta 15 decimales, cuya composición conjunta suma exactamente 1.
  Un peso desconocido no se transforma en cero. Una composición incompleta no se renormaliza automáticamente.
  Un peso explícitamente cero no participa en la redistribución.

Se admiten números finitos y decimales en texto. Para importes grandes o precisión explícita, usar texto.
Los valores fuera del quantum declarado se rechazan; nunca se redondean silenciosamente.
El algoritmo conserva los signos de saldos y movimientos conocidos. Evalúa la disponibilidad
apertura + ingresos + ajustes; esto no valida la representatividad financiera de esos insumos.

## Método

1. Calcula disponibilidad por grupo.
2. Calcula la propuesta original proporcional del total.
3. Considera solo grupos elegibles, con peso positivo y disponibilidad positiva.
4. Si la cuota proporcional alcanza una capacidad, asigna esa capacidad y retira el grupo.
5. Reparte el saldo entre los restantes con los pesos **originales relativos**.
6. Repite hasta asignar todo o agotar capacidades elegibles.

En precisión continua equivale a limitar cuotas proporcionales con un multiplicador común;
no recorta un stock final calculado después.
A la precisión monetaria declarada utiliza enteros BigInt y mayor resto para asignar unidades indivisibles.
Los empates se resuelven por identificador ordinal, independientemente del orden de entrada.
Esta cuantización está declarada en la salida; no se redondean los stocks para ocultar diferencias.

**Invariantes monetarias exactas:**

- Suma de propuestas originales = salida solicitada.
- Suma de salidas asignadas + salida no asignada = salida solicitada.
- Cierre = apertura + ingresos + ajustes − salida asignada.
- En todo resultado factible, todos los cierres son >= 0.

Los resultados monetarios son decimales en texto, serializables como JSON, no BigInt.
effectiveWeight incluye la fracción exacta **asignado/solicitado** y una aproximación de presentación a 15 decimales.
assignedMix usa **asignado/total asignado**. No recalcular importes a partir de porcentajes aproximados.
Con salida total cero, la fracción 0/0 se representa como null, nunca NaN.

redistributedOutflow por grupo es la diferencia con signo frente a su propuesta.
El total redistribuido suma únicamente diferencias positivas; sumar valores absolutos contaría dos veces los traslados de estimación.

## Ejemplo matemático de prueba (no corresponde a una distribución real de FORUS)

~~~ts
const result = distributeConstrainedOutflow({
  context: {
    poolKey: 'ejemplo-hermanos', scenarioKey: 'piloto',
    sourceRevision: 'fixture-v1', unit: 'unidad-monetaria-ejemplo',
  },
  period: { year: 2026, month: 1 },
  amountDecimals: 6,
  totalOutflow: 1000,
  detailEvidence: 'projected',
  groups: [
    { id: 'INVIERNO', poolKey: 'ejemplo-hermanos',
      opening: 500, receipts: 0, adjustments: 0, weight: 0.7, eligible: true },
    { id: 'VERANO', poolKey: 'ejemplo-hermanos',
      opening: 1500, receipts: 0, adjustments: 0, weight: 0.3, eligible: true },
  ],
});
~~~

Resultado: propuestas 700/300, asignaciones **500/500**, cierres **0/1000**, pesos efectivos **50%/50%** y 200 redistribuidos.

## Estados y restricciones

- feasible: salida total asignada y disponibilidades/cierres no negativos.
- infeasible: capacidades elegibles insuficientes; conserva el total solicitado y devuelve el faltante explícito.
- Si una disponibilidad es negativa, el período completo no se distribuye: asignado 0, faltante igual al total.
  El saldo negativo permanece visible con su diagnóstico; no es un cierre validado ni un resultado factible.
- incomplete-data: faltan importes, pesos, contexto o procedencia; asignado y faltante son null, no ceros.
- invalid-input: identificadores repetidos, otros totales padre, datos no finitos, porcentajes inválidos o composición distinta de 100%.
- blocked-continuity: la secuencia no atraviesa un período previo sin resolver.

Un grupo no elegible puede pertenecer al universo original, pero no recibe salidas; su cuota se ofrece a los elegibles.
El motor no comprueba la verdad comercial de las etiquetas declaradas: la selección del pool y de la elegibilidad requiere validación de negocio.

## Secuencia mensual

simulateConstrainedOutflowSequence([{input, openingSource}, ...]) conserva el motor mensual.

- Primer mes: openingSource = 'provided'.
- Continuación: openingSource = 'previous-closing', con aperturas null para solicitar explícitamente el arrastre.
- Se exige período consecutivo, mismo universo, pool, escenario, revisión, unidad y precisión.
- Una apertura explícita posterior solo se admite si coincide exactamente con el cierre anterior.
- No sobrescribe aperturas, no reancla y no cruza huecos ni resultados no factibles.
- No arrastra el faltante como nueva demanda ni inventa movimientos.
- No muta las entradas.

Las pruebas incluyen una secuencia de doce meses. Esta capacidad no implica integración con la planificación anual productiva.

## Insumos pendientes para CATERPILLAR / CALZADO / MUJER / BOTIN

El lector vigente distingue saldos financieros **por Colección** (TB_PLAN_FLUJO_INVENTARIO,
contrastados con TB_INVENTARIO_HISTORICO) y costos comerciales por Género/Tipo (TB_TBX_VENTA_TRX_INV_ERP_CL).
Los saldos GT vigentes son estimados mediante composiciones; no son aperturas físicas directamente observadas.
Las hojas intermedias todavía no tienen una apertura financiera conectada.

Campos existentes que un futuro adaptador podría reutilizar, sin cambiar su significado:
STOCK_INICIAL_VNUEVO/STOCK_FINAL_VNUEVO y CALCULO_AJUSTE_STOCK en la fuente financiera de Colección;
VNUEVO para el contraste original; COSTO en el comercial observado; Cto_en_Bodega_Pesos para recepciones;
VENTA_COSTO de Toolbox con la normalización de signo del lector existente.
Un ajuste financiero publicado no equivale a una recepción física.

Para distribuir entre Tipos de MUJER hacen falta, conjuntamente:

1. Aperturas, ingresos y ajustes comparables y suficientemente respaldados para todos los Tipos elegibles, en la misma unidad.
2. Un total padre de salidas proyectadas, con su procedencia al detalle y sin incluir movimientos ya observados que deban conservarse.
3. Una composición completa de pesos y aprobación de qué grupos pueden asumir esa proyección.
4. Revisiones de fuentes y continuidad compatibles.

Toolbox aporta agregados comerciales; TB_REPORTE_ACUMULATIVO aporta recepciones sin stock valorizado directo por Tipo.
El algoritmo no resuelve esas brechas ni crea una metodología de apertura nueva.

## Integración posterior, no implementada

Preparar un adaptador que reúna **todos los hermanos del mismo total**, ejecutar una vez por pool/mes/escenario
y entregar el resultado a las filas de la hoja con procedencia experimental y faltantes visibles.
No ejecutar independientemente por el Tipo que esté seleccionado: produciría repartos incompatibles.
Mantener ventas/costos observados intactos y conservar el escenario vigente para comparación.
El reparto a costo no determina por sí solo ventas ni márgenes; su futura conexión requiere una regla financiera adicional aprobada.
No se agrega ningún botón ni selector en este hito.

## Verificación local

~~~sh
node --no-warnings --test components/flujo-inventario-genero-tipo-coleccion/constrained-outflow-model.test.mjs
npm run lint -- --incremental false
~~~

Las pruebas usan fixtures matemáticos, incluido el ejemplo 500/1500, cuantización decimal,
restricciones y continuidad; además verifican 1.000 casos deterministas de conservación/capacidad.
No consultan BigQuery.
