# H4.3B.2E — Planificación intermedia desde septiembre de 2026

Ámbito exclusivo: Género y Género/Tipo de V2/2026, sin Colección. El corte lógico financiero es septiembre; octubre–diciembre son prospectivos aunque existan movimientos REAL posteriores. No es una instantánea inmutable ni un backtest demostrado con fuentes disponibles al 30 de septiembre. La reconstrucción H4.2C sigue siendo retrospectiva y provisional.

## Datos comerciales

El selector general REAL/FORECAST no cambia. En el escenario intermedio se excluye REAL antes de seleccionar los insumos futuros. Noviembre y diciembre utilizan exclusivamente el FORECAST compatible 2026FR validado por el selector vigente. Si FR desaparece al llegar REAL, el mes queda pendiente; no se reutiliza REAL retroactivamente.

Octubre prioriza una pareja FORECAST utilizable cuya ejecución publicada sea anterior o igual al 30-09-2026. No hay tal pareja en la captura verificada. El respaldo es el mes homólogo GT de 2025 o 2024, usando la selección conjunta y los controles de calidad ya existentes. En esta captura octubre 2025 tiene una composición negativa, por lo que se usa 2024.

La venta de octubre histórico se multiplica por venta GT enero–septiembre 2026 / venta GT enero–septiembre del año de referencia. El costo se ajusta por su propio cociente. Ambos cocientes usan exactamente los mismos grupos presentes en las dos ventanas YTD, controles de extracción aprobados, claves únicas, clasificación válida y totales positivos. La captura tiene una cohorte común de 19 grupos. Se conserva el mix mensual conjunto original mediante el mismo distribuidor comercial y sus ponderaciones separadas de venta y costo.

La cohorte de calibración no equivale a cobertura completa del universo de 25 grupos. La evolución común se aplica como supuesto estadístico al mix mensual histórico; no mide la demanda física de grupos ausentes. No se imputan registros mensuales cero. No se suman importes Toolbox y GT: octubre se estima en el universo GT; noviembre y diciembre conservan anclas Toolbox, con GT solo como participaciones normalizadas. No se usa TY_ESTIMADO ni movimiento de octubre 2026 para calibrar octubre.

## Ingresos y atribución

El publicador existente expone únicamente referencias financieras históricas verificadas de 2024/2025 que ya estaban cargadas: misma tabla, versión, mes, cobertura técnica y Colecciones únicas. Esto no modifica los importes de la hoja general ni consulta otra fuente.

Octubre usa el patrón nominal mensual 2025, con respaldo 2024 solo si falta un candidato elegible de 2025. La procedencia informa ambos importes cuando están disponibles y su diferencia como incertidumbre. No se promedian, no se añade crecimiento, no se usa el cero sin evidencia ni el ajuste residual de octubre. Noviembre y diciembre reutilizan las anclas efectivas compatibles del escenario general, incluidas sus ediciones existentes.

Se añade una opción explícita al motor mínimo existente: base-september. Conserva intactas O1/O2 y la sensibilidad de 30 días para pruebas aisladas. La base toma el cierre H4.2C de septiembre, atribuye solo necesidades mínimas sujeto al presupuesto de cada mes, supone ajustes futuros cero y deja todo excedente como residual. No hay atribución adicional por cobertura ni nuevo motor.

Cada mes conserva presupuesto = atribuido + residual al quantum 0,000000001 MM$. Un déficit mantiene candidato negativo para diagnóstico, cierre válido nulo y continuidad bloqueada; no se aplica clamp. Los grupos sin costos permanecen visibles e incompletos. DF agregado exige cobertura completa del mismo alcance; no se combina el stock de seis Tipos con el costo de ocho.

## Revisiones, interfaz y validación

La caché conjunta usa Marca/Clase, revisión financiera/comercial, referencias históricas y FORECAST seleccionado; no depende del Género/Tipo visitado. Se validan nuevamente identidad y versiones antes de recuperar una entrada. Nuevos valores REAL de octubre no alimentan la proyección. Una revisión válida del histórico o FR sí puede actualizarla: no existe persistencia nueva de snapshots entre recargas. Las revisiones figuran en procedencia y el encabezado lo aclara.

Se retiran los selectores técnicos de la hoja principal, manteniendo la grilla de once filas y el panel de ingresos. La hoja general, Colección, V1, 2027, H4.1 y H4.2C no cambian sus cálculos. El único cambio en el publicador general es entregar metadatos históricos opcionales al adaptador de ingresos.

Pruebas: corte fijo, exclusión REAL y ausencia de FR, calidad mensual/YTD, referencias de ingresos, continuidad, necesidades, faltantes, conservación exacta y residual, 25 grupos con cobertura parcial, DF de alcance compatible, historia enero–septiembre y H1 idénticos, motores O1/O2 preservados y navegador con respuestas capturadas. Los fixtures son exclusivamente de prueba; la aplicación consume los contratos activos y no los importa. Sin lecturas nuevas ni escrituras BigQuery, guardado, commits o push.
