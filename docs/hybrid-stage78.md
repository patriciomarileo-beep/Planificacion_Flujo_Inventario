# Etapa 7.8: originales del Híbrido mediante lectores normales

Actualización: la política general de presupuesto y la actualización selectiva normal se completaron en la Etapa 7.9; ver `docs/hybrid-stage79.md`. Los pendientes descritos al final de este documento corresponden al cierre de la Etapa 7.8.

La preparación confiable del servidor utiliza los GET normales de V2 en el mismo proceso. Reutiliza sus lectores, cachés, autenticación corporativa, validaciones y presupuestos; no replica SQL ni crea lectores financieros. No realiza solicitudes HTTP a su propio servidor.

El coordinador de guardado y la recuperación entregan al resolver la solicitud ya autenticada. El adaptador sólo transmite las cabeceras corporativas necesarias y genera los parámetros financieros en el servidor. No transmite el cuerpo del checkpoint, identidades de originales del navegador ni cabeceras de escritura. Cada GET conserva su autorización normal.

## Alcance y comprobaciones

- Marca y Clase parametrizadas; contrato financiero vigente de 2026 con referencias 2024/2025 y presupuesto 2027. Otros años se rechazan explícitamente.
- Fuentes normales: versiones, histórico observado completo, complemento de stocks/recepciones, catálogo, ventas y desglose por negocio, margen contable, Royalty, presupuesto y tres históricos financieros.
- El complemento comprueba su autorización antes de preparar los demás insumos financieros. Sus errores no se convierten en ausencia ni en ceros.
- Se comprueban contexto, permisos, vigencia y revisiones coherentes antes y después de la preparación. Las respuestas nativas deben conservar la revisión correspondiente; no se reasignan revisiones antiguas.
- Los originales ya preparados se reutilizan sólo para el mismo contexto, permisos, fuentes y calendario comercial, mientras su vigencia sea compatible. Se conserva el límite de un original inmutable y las solicitudes en curso del resolver.
- Los manifiestos sólo participan si está activo el arranque local de pruebas. Una prueba local no puede escapar hacia lectores normales seleccionando otro contexto; la captura congelada sigue excluida del guardado real.

La integración no cambia los SQL, las fórmulas, el editor, las reglas de distribución, las cachés originales de los otros modelos ni sus políticas. Tampoco modifica los controles presupuestarios o las autorizaciones de escritura. El ejecutor real continúa deshabilitado por defecto y mantiene su lista explícita de contextos autorizados.

## Validación acotada

Pruebas sin red ni BigQuery con MARCA SINTETICA ALFA/CALZADO, BETA/VESTUARIO y GAMMA/ACCESORIOS, todas de 2026. Las dos primeras también preparan el escenario financiero completo mediante el motor existente a partir de la plantilla íntegramente sintética: 26 hojas y 312 registros por caso, originales inmutables, Royalty y reutilización exacta del mismo original. No representan cobertura financiera real de ninguna marca.

Se comprueban separación de contextos, periodos de referencia, credenciales transmitidas sólo a los handlers autorizados, rechazo de originales elegidos por el navegador, errores 403/413/502, revisiones incompatibles, cambio de identidad corporativa, aislamiento local y bloqueo de escritura por defecto. Los métodos de consulta y escritura de BigQuery y la red se sustituyen por rechazos durante las pruebas.

Ejecución local acotada: `node --test --test-isolation=none tests/hybrid-normal-originals.test.mjs`. TypeScript: `node node_modules/typescript/bin/tsc --noEmit --incremental false`.

## Pendientes que no cambia esta etapa

La nueva política general de presupuesto y la actualización automática integral de fuentes se resolverán por separado. El presupuesto local del Híbrido aún puede restringir marcas concretas; esta integración no las autoriza. Una prueba local basada en un manifiesto incompatible conserva su bloqueo de vigencia. No se verificaron IAM, ocupación ni fuentes reales, no se ejecutó SQL y no se habilitó el guardado. La certificación Linux / 1 GiB permanece pendiente.

## Archivos

- `lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-normal-sources.ts`: composición de los handlers normales existentes.
- `lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-source-registry.ts`: selección normal frente a prueba local; elimina registros manuales del recorrido normal.
- `lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-server-originals.ts`: solicitud autenticada hacia el proveedor y límite explícito de 2026.
- `lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-real-service.ts`: conecta el proveedor normal sin habilitar ejecución.
- `lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-save-coordinator.ts`: conserva la solicitud autenticada en preparación y revalidación.
- `lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-recovery.ts`: conserva la solicitud autenticada al verificar originales actuales.
- `tests/hybrid-normal-originals.test.mjs`.
- `tests/fixtures/hybrid-normal-sources.mjs`.
- `docs/hybrid-stage77.md`: aclara la sustitución del registro manual desde esta etapa.
- `docs/hybrid-stage78.md`.
