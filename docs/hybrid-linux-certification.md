# Certificación pendiente: Next standalone y originales confiables, Linux / 1 GiB

Este procedimiento prepara una prueba aislada. **No certifica Cloud Run ni habilita BigQuery.** El artefacto generado incorpora rutas y autorización sintéticas y un SDK que rechaza cualquier consulta o escritura real. No debe publicarse ni desplegarse como aplicación corporativa.

## Preparar sin consultar fuentes

Requiere Linux, Docker y un navegador Playwright en otro contenedor. Usar sólo la captura autorizada de ROCKFORD y los metadatos preservados de sus mismas seis revisiones. No montar ADC, secretos de Google, `.env*`, cachés de MERRELL ni otras planificaciones.

Desde la raíz del repositorio:

```bash
node scripts/menus/flujo-inventario-gtc/prepare-hybrid-certification.mjs \
  --manifest=.cache/hybrid-local-rockford-live/2026-12-16-8b80a42133cb2171/manifest.json \
  --metadata=/ruta/segura/metadata-fixture.json \
  --origin=http://backend:8080
```

El comando comprueba hashes y revisiones y entrega un directorio temporal nuevo con código, captura, páginas de prueba y Dockerfile standalone. No cambia el repositorio ni inicia servicios. El directorio incluye `CERTIFICATION_ONLY.txt` y la imagen lleva la etiqueta `org.forus.certification-only=true`.

Construir la imagen **sólo desde ese directorio temporal**:

```bash
docker build -t hybrid-certification:local /directorio/temporal/generado
docker network create --internal hybrid-certification
```

Proporcionar un token aleatorio exclusivo de la prueba en `HYBRID_CERT_TOKEN`, compartido únicamente entre ambos contenedores. No reutilizar sesiones corporativas. Mantener fuera de registros su valor.

```bash
docker run -d --name hybrid-cert-backend --network hybrid-certification \
  --network-alias backend --memory=1g --memory-swap=1g \
  -e HYBRID_CERT_TOKEN -e HYBRID_REAL_PERSISTENCE_ENABLED=false \
  hybrid-certification:local
```

La red interna no tiene salida a Google. El SDK de prueba sólo permite los metadatos preservados y rechaza SQL antes de I/O. La autorización y los lectores productivos no se modifican; `/api/.../local-cache` debe seguir cerrado en producción y los flags de captura congelada deben permanecer desactivados. `/cert` usa componentes compartidos únicamente dentro del artefacto aislado.

Se carga el SDK real fijado en dependencias y se construye su cliente para incluir su memoria residente. Sus métodos de red se sustituyen por el transporte de prueba. La sesión corporativa, IAM y la red real siguen pendientes de validación final en Cloud Run.

Ejecutar el driver en otro contenedor Linux que ya tenga Playwright y Chromium compatibles, unido a la misma red y con el repositorio montado en sólo lectura. Definir `HYBRID_CERT_ORIGIN=http://backend:8080`, `HYBRID_CERT_TOKEN`, `HYBRID_CERT_OUTPUT` en un volumen escribible y, si hace falta, `HYBRID_CERT_PLAYWRIGHT_PACKAGE` con la ruta absoluta a su `package.json` instalado:

```bash
node /repositorio/scripts/menus/flujo-inventario-gtc/run-hybrid-certification.mjs
```

## Recorrido y mediciones

- Carga inicial y navegación por las ramas disponibles, preservando 24 hojas efectivas y 288 registros.
- Tres ciclos cortos de Aplicar, Descartar y Restaurar; guardado y recuperación en memoria mediante el adaptador del SDK y los originales confiables del servidor; edición posterior.
- Solicitudes financieras de 1, 2, 5, 10 y 20, seguidas de observación en reposo.
- El backend registra RSS, heap, buffers y máximo RSS del proceso, además de `memory.current`, `memory.peak`, `memory.max`, `memory.events` y límite de swap del cgroup.
- El navegador y sus Workers permanecen fuera del cgroup del backend. Registrar sus heaps por CDP y el proceso del controlador por separado; no sumar sus consumos para certificar Next.
- El driver exige límite efectivo de 1.073.741.824 bytes, producción sin modo congelado, ausencia de OOM y cero consultas financieras. Un error aborta sin ampliar límites.

Conservar resultados JSON, `docker stats --no-stream hybrid-cert-backend`, `docker inspect` (sólo estado y límites, sin variables secretas), eventos de OOM y logs sanitizados. El pico del build no es memoria del servicio; medir desde un contenedor runtime nuevo.

Aceptar únicamente si las hojas y operaciones se conservan exactamente, los rechazos legítimos mantienen el aplicado y borrador, no hay OOM ni crecimiento persistente después del reposo y queda margen operativo dentro de 1 GiB. La certificación final de Cloud Run requiere repetir allí bajo su configuración efectiva de concurrencia 20, sin credenciales de escritura ni salida a BigQuery en la prueba.

No usar el resultado de un arnés que reúne controlador, Worker y backend en un único proceso como certificación del backend desplegado.
