# H4.3B.2F — Cobertura comercial GT con evidencia y conservación

## Alcance y resultado comprobado

Se amplía el mismo distribuidor conjunto comercial de la base V2/2026. No cambia los agregados de H4.3B.2E, el corte en septiembre ni las anclas de ingresos. El motor de reposición mínima recibe los nuevos costos y recalcula su trayectoria; H4.2C, H4.2F, H4.1, la hoja general, Colección y 2027 no cambian.

Con la captura verificada del 24-11-2026: 25 grupos, 18 completos/1 parcial/6 pendientes antes; 19 completos/1 parcial/5 pendientes después. Se completa únicamente UNISEX/ZAPATO, de forma provisional y de confianza baja. MUJER permanece con 6/8 completos, SLIP ON parcial y GUILLERMINA pendiente. Sus DF futuros siguen bloqueados por cobertura financiera incompleta. La versión comercial fue contrastada por metadatos el 25-11-2026 y coincide: 2026-11-11T18:09:58.575Z. No se hicieron SELECT nuevos.

## Jerarquía y calidad

A: el contrato actual no proporciona una pareja de forecast GT preexistente para los siete grupos. Los REAL posteriores a septiembre no se reclasifican como proyección.

B: se conserva toda pareja del marco mensual histórico válido que ya utilizaba el distribuidor. Para recuperar un grupo ausente se buscan referencias del mismo GT en otros marcos conjuntos completos de 2024/2025, con la validación de calidad vigente; se prioriza 2024. Se traduce su participación al denominador del marco principal antes de normalizar conjuntamente. Un año con duplicados, importes inválidos, netos negativos o advertencia de calidad no se convierte en un respaldo válido. No hay recuperación real adicional de nivel B para estos siete grupos en la captura. SLIP ON conserva diciembre de 2024 con advertencia de margen histórico negativo, sin inventar octubre/noviembre.

C: UNISEX/ZAPATO no tiene registros identificados en 2024/2025, pero tiene 212 registros comerciales agregados en ocho meses de 2026: febrero–septiembre. Los controles no certifican que cada registro sea una transacción operacional única. Sus ventas registradas suman 36,936278 MM$ y sus costos 14,858220971191253 MM$.

Se exige actividad en al menos seis meses (dos trimestres dentro del corte), actividad en septiembre, parejas mensuales positivas con costo no superior a venta, claves de extracción únicas, universo GT compatible, misma versión y controles aprobados. Este mínimo es una salvaguarda técnica explícita de esta estimación provisional, no una política comercial aprobada. No se imputan ceros a los meses propios sin registros.

Para los mismos meses con registros del grupo, se suman los importes comerciales de todo el universo GT compatible. No se mezcla Toolbox en esos denominadores. En esta captura:

- Referencia relativa de venta = 36,936278 / 18.956,434809 = 0,0019484823160135394.
- Referencia relativa de costo = 14,858220971191253 / 8.034,7459055956815 = 0,0018492459059400324.

Cada proporción multiplica su denominador histórico mensual principal para obtener pesos comparables a los existentes. Estos pesos y todos los anteriores se normalizan juntos; las participaciones finales son ligeramente inferiores a los cocientes YTD porque no se añaden importes sobre una distribución que ya absorbía el 100% del total.

No hay una curva anual propia demostrada para UNISEX/ZAPATO. Se asume continuidad de su participación relativa sobre la curva agregada mensual del escenario, sin copiar la curva de otro Tipo ni aplicar dos veces estacionalidad. Se revisó la posibilidad de utilizar otros Géneros de ZAPATO, pero sus huecos y márgenes no permiten una cohorte comparable suficientemente consistente; no se adoptó ese reparto. La estimación queda identificada como baja confianza y pendiente de aprobación por negocio.

D: GUILLERMINA tiene cuatro meses escasos en 2026 y márgenes negativos, sin referencia homóloga futura; SLIP ON no tiene actividad registrada en 2026 y carece de octubre/noviembre; NINA/ZAPATILLA solo tiene actividad en septiembre 2026 y su octubre 2025 es negativo; NINO/BOTIN, NINO/ZAPATILLA y UNISEX/BOTA no tienen actividad registrada en el corte 2026 ni una referencia propia homóloga futura utilizable. Las ausencias siguen como desconocidas. No se certifica que su demanda física sea cero.

## Conservación y márgenes

La normalización conjunta conserva venta y costo agregados por separado, usando Hamilton y el quantum vigente de 0,000000001 MM$. Venta atribuida + venta no atribuida = venta del escenario; lo mismo para costo. No se modifican los totales de octubre ni los FORECAST de noviembre/diciembre. BOTIN, BOTA y otros grupos cambian ligeramente sus importes futuros porque el nuevo grupo participa del mismo total, no porque se alteren sus movimientos históricos.

Si una nueva referencia produce venta o costo no positivo al quantum, o costo superior a venta tras aplicar la pareja agregada, se rechaza la pareja completa y se renormalizan los restantes. No se aplica valor absoluto, clamp ni un margen común a todos los grupos. Las referencias previas con margen negativo se conservan con advertencia; no se presentan como una nueva estimación de calidad aprobada.

El residual comercial cero sigue siendo un reparto condicional entre grupos respaldados, no prueba de demanda cero de los pendientes. No existe evidencia para cuantificar una reserva comercial adicional para esos grupos. El residual de ingresos financieros sigue siendo un concepto diferente y se conserva explícitamente.

## Integración y regresiones

La opción interna recoverCoverage identifica esta revisión de la misma base; solo el caché activo de la hoja usa la ampliación. La variante técnica H4.3B.2E sin recuperación se conserva para comparar y ejecutar sus pruebas anteriores, sin controles extra en pantalla ni motores paralelos. Las cachés incluyen la política y las revisiones y no dependen del GT seleccionado. Ningún archivo de fixture se importa desde código productivo.

La interfaz calcula cuántos Tipos tienen los tres meses, meses parciales, pendientes y trayectoria financiera compatible. Los motivos y confianza llegan a los tooltips existentes. Una cobertura comercial completa no se etiqueta como planificación completa si falta continuidad financiera.

Las pruebas comparan ambas revisiones del escenario, cubren los siete grupos, preservan todo enero–septiembre y H1, verifican conservación exacta, déficits sin truncar, continuidad, restricciones de versión y ausencia, normalización conjunta y DF de MUJER parcial. Un caso sintético con ocho Tipos compatibles demuestra que el DF agregado se obtiene automáticamente mediante calculatePlanningFinancialDays, sin modificarla ni promediar indicadores de Tipos.

No se modifica la distribución adicional por cobertura: continúa fuera del alcance hasta H4.3B.2G. No se escribe BigQuery, no se guardan planes ni se cambia de rama, commit o push.
