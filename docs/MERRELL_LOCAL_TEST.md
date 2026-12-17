# Prueba local MERRELL con captura congelada

Se utiliza exclusivamente la captura real del 15/12/2026 para MERRELL/CALZADO/2026. La pantalla muestra: **Prueba local — captura MERRELL del 15/12/2026, no vigente**.

## Inicio personal

```powershell
Set-Location -LiteralPath 'C:/Users/pablo.nadinic/Desktop/Proyectos Forus/Planificacion_Flujo_Inventario'
npm run dev
```

Abrir http://localhost:3000 e iniciar personalmente la sesión corporativa. El arranque selecciona Modelo híbrido / MERRELL / CALZADO / 2026 / Datos originales. No se requiere usar la consola del navegador.

## Configuración

Preparada exclusivamente en `.env.development.local`: `NEXT_PUBLIC_HYBRID_LOCAL_MERRELL=true`, `HYBRID_LOCAL_MERRELL_FROZEN=true`, ruta y hash del manifiesto. Se exige development: esta modalidad no puede activarse en producción.

Los siete originales, ocho respuestas nativas, tres agregados históricos y metadatos de adquisición quedan en `.cache/hybrid-local-merrell-frozen/`, con manifiesto y hashes fijados. Se comprueban contexto, contratos, completitud y revisiones internas. Las cachés originales permanecen intactas. La identidad de captura separa los datos efectivos y escenarios de las fuentes vigentes. El catálogo parcial no sustituye al global.

Se conservan autenticación y permisos corporativos actuales. El transporte financiero congelado no tiene ejecutor BigQuery: un archivo ausente, alterado o incompatible bloquea la carga. Se conservan las fechas y procedencias originales, sin afirmar vigencia de las fuentes. La revalidación local comprueba integridad y permisos; el modo normal mantiene la verificación de revisiones actuales.

## Prueba manual

1. Comprobar aviso no vigente y contexto MERRELL/CALZADO/2026/Híbrido/Datos originales.
2. Recorrer General, los cinco Géneros y sus Tipos: 26 hojas potenciales y 312 posiciones mensuales. Los pendientes legítimos permanecen pendientes.
3. Modificar una celda futura habilitada, confirmar con Enter y Descartar cambios. El aplicado debe conservarse.
4. Repetir, Aplicar al escenario, navegar entre niveles y comprobar propagación y permanencia.
5. Usar Restaurar en esa celda y Aplicar para recuperar el original. Los históricos siguen protegidos.
6. Comprobar Royalty, indicadores y tooltips. Repetir tras cinco minutos: una actualización externa de Toolbox no invalida esta captura congelada.

GUARDAR y Planificación vigente guardada permanecen bloqueados con HTTP 423. Esta prueba usa Datos originales y cambios en memoria. Recargar el navegador inicia otra sesión de pruebas y no constituye un guardado.

La información faltante no se convierte en cero. El rechazo preexistente de ciertos objetivos DF de MUJER permanece pendiente; las fórmulas y restricciones no cambian.

## Volver al funcionamiento normal

Con el servidor detenido por el usuario, establecer `NEXT_PUBLIC_HYBRID_LOCAL_MERRELL=false` y ejecutar `npm run dev`. No borrar cachés ni registros presupuestarios. Las validaciones normales y productivas permanecen intactas.

## Validación con la captura real

El GMROI de General utiliza sus cierres mensuales publicados, independientemente de la validación de continuidad de apertura. Se conserva la diferencia de **16.669 CLP** entre diciembre de 2025 y enero de 2026; no se ajustan saldos ni se distribuye esa diferencia.

Los candidatos de ingresos de General, ventas/margen/ingresos de MUJER y ventas/margen/ingresos de MUJER/BOTIN pasan la validación y pueden aplicarse. Los cambios generales de ventas y margen continúan rechazándose cuando introducen una identidad financiera incompleta en NIÑA/SANDALIA. El error identifica esa trayectoria; no se inventan sus stocks ni ingresos.

El aplicado y el borrador se conservan ante un rechazo. Aplicar, Descartar y Restaurar reutilizan el editor existente. Las planificaciones anteriores siguen siendo recuperables mediante las pruebas locales simuladas; el guardado y la recuperación reales continúan bloqueados en esta modalidad.

Prueba de regresión, sin red ni BigQuery (requiere la captura local íntegra):

```powershell
node --expose-gc --experimental-strip-types --test-concurrency=1 --test tests/merrell-hybrid-gmroi.test.mjs
```
