# Evidencia reproducible — proyección comercial anual V2

**Datos sintéticos deterministas. No son cifras reales de Forus, presupuestos ni una validación autenticada de BigQuery.**

Generada por `collection-annual-projection.test.mjs` usando `prepareCollectionPlanningSource` / `projectCollectionCommercialYear` y los helpers financieros originales.

Caso de identidad: CATERPILLAR / CALZADO / Plan 2027 / Género Todos / Tipo Todos. Referencia financiera sintética mensual: BRICK & LIFE 100, ECOMMERCE 80, MARKETPLACE 60, WHOLESALE 40 MM CLP; total 280 MM CLP. Márgenes de hipótesis: 50%, 40%, 30%, 25%. Ningún importe de esta evidencia está en producción.

## Metodología

- M26/M25: participación del mismo mes, de una colección con igual edad respecto del año de movimiento, en 2026/2025. Numerador seleccionado dividido por total Marca/Clase/Negocio/Mes, incluidas las categorías sin clasificación.
- P26/P25: sumas de numeradores divididas por sumas de denominadores de meses válidos de la misma etapa en 2026/2025; hipótesis de persistencia de participación, sin crecimiento adicional.
- C: porcentaje explícito configurado para un escenario sin respaldo; no se usa en estas dos tablas y no tiene valor por defecto.
- Las advertencias de repetición y participaciones fuera de rango se conservan. Esos registros no son donantes válidos.
- El costo se obtiene en el motor/helper original con venta y margen. No se infiere stock inicial, ingresos ni ajustes.

Las referencias son dos cohortes sintéticas por caso. La igualdad de importes no demuestra conciliación contable con Toolbox. Los escenarios no deben sumarse como si fueran una distribución completa.

## INVIERNO-2027 · Plan 2027

| Mes | Etapa | BRICK & LIFE | ECOMMERCE | MARKETPLACE | WHOLESALE | Total MM CLP | Método y referencia |
|---|---|---:|---:|---:|---:|---:|---|
| Ene | anticipada | 20 | 8 | 3 | 6 | 37 | BL: M26; E: M26; M: M26; W: M25 |
| Feb | anticipada | 20 | 8 | 3 | 6 | 37 | BL: M26; E: P26; M: M26; W: M25 |
| Mar | principal | 50 | 32 | 18 | 8 | 108 | BL: M26; E: M26; M: M26; W: M26 |
| Abr | principal | 50 | 32 | 18 | 8 | 108 | BL: M26; E: M26; M: M26; W: M26 |
| May | principal | 50 | 32 | 18 | 8 | 108 | BL: M26; E: M26; M: M26; W: M26 |
| Jun | principal | 50 | 32 | 18 | 8 | 108 | BL: M26; E: M26; M: M26; W: M26 |
| Jul | principal | 50 | 32 | 18 | 8 | 108 | BL: M26; E: M26; M: M26; W: M26 |
| Ago | principal | 50 | 32 | 18 | 8 | 108 | BL: M26; E: M26; M: M26; W: M26 |
| Sep | residual | 10 | 6,4 | 3,6 | 1,6 | 21,6 | BL: M25; E: M25; M: M25; W: M25 |
| Oct | residual | 10 | 6,4 | 3,6 | 1,6 | 21,6 | BL: M25; E: M25; M: M25; W: M25 |
| Nov | residual | 10 | 6,4 | 3,6 | 1,6 | 21,6 | BL: M25; E: M25; M: M25; W: M25 |
| Dic | residual | 10 | 6,4 | 3,6 | 1,6 | 21,6 | BL: P25; E: P25; M: P25; W: P25 |

Detalle de procedencia y advertencias por mes:

- **Ene:** "INVIERNO-2026" · movimiento 2026 · meses 1; "INVIERNO-2025" · movimiento 2025 · meses 1. Participación fuera de 0–100%; se conservan los signos y no se distribuye el plan.
- **Feb:** "INVIERNO-2026" · movimiento 2026 · meses 2; "INVIERNO-2026" · movimiento 2026 · meses 1; "INVIERNO-2025" · movimiento 2025 · meses 2. Hipótesis de persistencia de participación por etapa: sumas de numeradores / sumas de denominadores de meses válidos; no certifica reparto entre todas las colecciones. Participación fuera de 0–100%; se conservan los signos y no se distribuye el plan.
- **Mar:** "INVIERNO-2026" · movimiento 2026 · meses 3. Sin advertencias en los datos de prueba.
- **Abr:** "INVIERNO-2026" · movimiento 2026 · meses 4. Sin advertencias en los datos de prueba.
- **May:** "INVIERNO-2026" · movimiento 2026 · meses 5. Sin advertencias en los datos de prueba.
- **Jun:** "INVIERNO-2026" · movimiento 2026 · meses 6. Sin advertencias en los datos de prueba.
- **Jul:** "INVIERNO-2026" · movimiento 2026 · meses 7. Sin advertencias en los datos de prueba.
- **Ago:** "INVIERNO-2026" · movimiento 2026 · meses 8. Sin advertencias en los datos de prueba.
- **Sep:** "INVIERNO-2025" · movimiento 2025 · meses 9. Período con incidencias de registros repetidos. No se corrigen ni deduplican importes; excluido de la propuesta automática.
- **Oct:** "INVIERNO-2025" · movimiento 2025 · meses 10. Sin advertencias en los datos de prueba.
- **Nov:** "INVIERNO-2025" · movimiento 2025 · meses 11. Sin advertencias en los datos de prueba.
- **Dic:** "INVIERNO-2025" · movimiento 2025 · meses 9,10,11. Período con incidencias de registros repetidos. No se corrigen ni deduplican importes; excluido de la propuesta automática. Hipótesis de persistencia de participación por etapa: sumas de numeradores / sumas de denominadores de meses válidos; no certifica reparto entre todas las colecciones.

## INVIERNO-2026 · Plan 2027

| Mes | Etapa | BRICK & LIFE | ECOMMERCE | MARKETPLACE | WHOLESALE | Total MM CLP | Método y referencia |
|---|---|---:|---:|---:|---:|---:|---|
| Ene | residual | 10 | 6,4 | 3,6 | 1,6 | 21,6 | BL: M26; E: M26; M: M26; W: M26 |
| Feb | residual | 10 | 6,4 | 3,6 | 1,6 | 21,6 | BL: M26; E: M26; M: M26; W: M26 |
| Mar | residual | 10 | 6,4 | 3,6 | 1,6 | 21,6 | BL: M26; E: M26; M: M26; W: M26 |
| Abr | residual | 10 | 6,4 | 3,6 | 1,6 | 21,6 | BL: M26; E: M26; M: M26; W: M26 |
| May | residual | 10 | 6,4 | 3,6 | 1,6 | 21,6 | BL: M26; E: M26; M: M26; W: M26 |
| Jun | residual | 10 | 6,4 | 3,6 | 1,6 | 21,6 | BL: M26; E: M26; M: M26; W: M26 |
| Jul | residual | 10 | 6,4 | 3,6 | 1,6 | 21,6 | BL: M26; E: M26; M: M26; W: M26 |
| Ago | residual | 10 | 6,4 | 3,6 | 1,6 | 21,6 | BL: M26; E: M26; M: M26; W: M26 |
| Sep | residual | 10 | 6,4 | 3,6 | 1,6 | 21,6 | BL: M25; E: M25; M: M25; W: M25 |
| Oct | residual | 10 | 6,4 | 3,6 | 1,6 | 21,6 | BL: M26; E: M26; M: M26; W: M26 |
| Nov | residual | 10 | 6,4 | 3,6 | 1,6 | 21,6 | BL: M26; E: M26; M: M26; W: M26 |
| Dic | residual | 10 | 6,4 | 3,6 | 1,6 | 21,6 | BL: M26; E: M26; M: M26; W: M26 |

Detalle de procedencia y advertencias por mes:

- **Ene:** "INVIERNO-2025" · movimiento 2026 · meses 1. Sin advertencias en los datos de prueba.
- **Feb:** "INVIERNO-2025" · movimiento 2026 · meses 2. Sin advertencias en los datos de prueba.
- **Mar:** "INVIERNO-2025" · movimiento 2026 · meses 3. Sin advertencias en los datos de prueba.
- **Abr:** "INVIERNO-2025" · movimiento 2026 · meses 4. Sin advertencias en los datos de prueba.
- **May:** "INVIERNO-2025" · movimiento 2026 · meses 5. Sin advertencias en los datos de prueba.
- **Jun:** "INVIERNO-2025" · movimiento 2026 · meses 6. Sin advertencias en los datos de prueba.
- **Jul:** "INVIERNO-2025" · movimiento 2026 · meses 7. Sin advertencias en los datos de prueba.
- **Ago:** "INVIERNO-2025" · movimiento 2026 · meses 8. Sin advertencias en los datos de prueba.
- **Sep:** "INVIERNO-2024" · movimiento 2025 · meses 9. Período con incidencias de registros repetidos. No se corrigen ni deduplican importes; excluido de la propuesta automática.
- **Oct:** "INVIERNO-2025" · movimiento 2026 · meses 10. Sin advertencias en los datos de prueba.
- **Nov:** "INVIERNO-2025" · movimiento 2026 · meses 11. Sin advertencias en los datos de prueba.
- **Dic:** "INVIERNO-2025" · movimiento 2026 · meses 12. Período con incidencias de registros repetidos. No se corrigen ni deduplican importes; excluido de la propuesta automática.

## Límites de la implementación

Se reutiliza el GET de participaciones de V2, máximo 250 MB por consulta, con un máximo de dos referencias y sus cachés existentes. La segunda solo se solicita cuando la primera tiene cobertura insuficiente o períodos advertidos. No se crea otro SQL ni se cambian límites.

El GET devuelve selección frente al resto. Los controles distinguen importe asignado en este escenario y resto; no certifican un reparto global. `reconcileCollectionCommercialSet` exige un conjunto sin duplicados, fuentes compatibles y marcos comparables, y rechaza sobreasignaciones. Si falta una colección, un período, una clasificación o una versión compatible, la cobertura queda parcial. Nunca se normaliza aisladamente la selección para forzar coincidencia.
