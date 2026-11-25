import test from 'node:test';
import assert from 'node:assert/strict';
import { planningActualOrigin } from './planning-actuals.ts';

const real = 'Toolbox · ANO_2 2026E · ORIGEN_DATO = REAL · 1/2026';

test('REAL requires explicit selected origin and a usable amount, including a confirmed zero', () => {
  for (const value of [0, '0', 123.456789, -2]) assert.equal(planningActualOrigin(value, real), 'REAL');
  for (const origin of [real, 'Sugerida: ' + real, 'Plan guardado en BigQuery · ' + real,
    'Margen por negocio: (venta - salida a costo) / venta × 100 · ' + real + ' · ' + real,
    "Toolbox · ORIGEN_DATO = 'REAL'", 'Toolbox · origen_dato=real']) {
    assert.equal(planningActualOrigin(100, origin), 'REAL');
  }
  for (const value of [null, undefined, '', ' ', NaN, Infinity, 'Pendiente']) assert.equal(planningActualOrigin(value, real), undefined);
});

test('history, forecast, budget, manual and recalculated values never inherit REAL from a reference', () => {
  for (const origin of ['Histórico BigQuery · Solo lectura', 'Plan anual guardado en BigQuery',
    'Toolbox · ANO_2 2026FR · Sin registros REAL', 'Toolbox · ANO_2 2027_E · Sin filtro ORIGEN_DATO',
    'ORIGEN_DATO = REALIZADO', 'Manual mensual · ' + real, 'Distribución proporcional · Total manual 100 · ' + real,
    'Venta neta proyectada × (1 - margen estimado / 100). ' + real,
    'Venta del negocio × (1 - margen conservado / 100). ' + real]) {
    assert.equal(planningActualOrigin(100, origin), undefined, origin);
  }
  assert.equal(planningActualOrigin(100, real, true), undefined);
});
