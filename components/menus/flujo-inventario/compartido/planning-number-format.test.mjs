import test from 'node:test';
import assert from 'node:assert/strict';
import { formatPlanningDays, formatPlanningMargin, formatPlanningMoney, formatPlanningPercent, formatPlanningRatio, planningEditValue } from './planning-number-format.ts';

test('money presentation rounds in Chilean format with exactly zero or two decimals', () => {
  assert.equal(formatPlanningMoney(2389.46, 0), '2.389');
  assert.equal(formatPlanningMoney(2563.54, 0), '2.564');
  assert.equal(formatPlanningMoney(2389.46, 2), '2.389,46');
  assert.equal(formatPlanningMoney(2563.54, 2), '2.563,54');
  assert.equal(formatPlanningMoney(1000, 2), '1.000,00');
  assert.equal(formatPlanningMoney(0, 0), '0');
  assert.equal(formatPlanningMoney(-0, 2), '0,00');
  assert.equal(formatPlanningMoney(-0.004, 2), '0,00');
  assert.equal(formatPlanningMoney(-0.005, 2), '-0,01');
  assert.equal(formatPlanningMoney(-0.4, 0), '0');
  assert.equal(formatPlanningMoney(-12.76, 0), '-13');
});
test('switching display precision never changes source amounts, even across repeated toggles', () => {
  const amounts = Object.freeze([2389.461234567, 2563.54, 0, -14.99]);
  const initial = JSON.stringify(amounts), total = amounts.reduce((sum, amount) => sum + amount, 0);
  for (let index = 0; index < 100; index++) amounts.forEach(value => formatPlanningMoney(value, index % 2 === 0 ? 0 : 2));
  assert.equal(JSON.stringify(amounts), initial);
  assert.equal(amounts.reduce((sum, amount) => sum + amount, 0), total);
});
test('editing uses the original suggestion rather than the rounded display and preserves manual drafts', () => {
  const original = 2389.461234567;
  assert.equal(planningEditValue(2389.46, original, false), original);
  assert.equal(planningEditValue('2563.549876', original, true), '2563.549876');
  assert.equal(planningEditValue('', original, true), '');
  assert.equal(planningEditValue('12.', original, true), '12.');
  assert.equal(planningEditValue('0', original, true), '0');
});
test('missing and invalid suggested values never manufacture a zero or overwrite the controlled input', () => {
  assert.equal(planningEditValue('', null, false), '');
  assert.equal(planningEditValue('19.0123', undefined, false), '19.0123');
  assert.equal(planningEditValue('7.25', Number.NaN, false), '7.25');
  assert.equal(planningEditValue('8.5', Infinity, false), '8.5');
  assert.equal(planningEditValue('0', 0, false), 0);
});

test('margin display uses one decimal without a percentage symbol or monetary precision settings', () => {
  assert.equal(formatPlanningMargin(57.94), '57,9');
  assert.equal(formatPlanningMargin(58.02), '58,0');
  assert.equal(formatPlanningMargin(58.79), '58,8');
  assert.equal(formatPlanningMargin(0), '0,0');
  assert.equal(formatPlanningMargin(100), '100,0');
  assert.equal(formatPlanningMargin(-0), '0,0');
  assert.equal(formatPlanningMargin(62.123456789), '62,1');
  assert.equal(formatPlanningMargin(58.02).includes('%'), false);
});
test('formatting a margin never changes its original editable value', () => {
  const original = 57.94123456789;
  for (const decimals of [0, 2, 0, 2]) {
    formatPlanningMoney(2389.46, decimals);
    assert.equal(formatPlanningMargin(original), '57,9');
    assert.equal(planningEditValue(original, undefined, false), original);
  }
  assert.equal(planningEditValue('62.123456789', original, true), '62.123456789');
});
test('ratio display uses one decimal independently of monetary precision', () => {
  assert.equal(formatPlanningRatio(1.24), '1,2');
  assert.equal(formatPlanningRatio(1.25), '1,3');
  assert.equal(formatPlanningRatio(1), '1,0');
  assert.equal(formatPlanningRatio(-0), '0,0');
  assert.equal(formatPlanningPercent(1.25), '1,3');
});

test('all day counts use the same Chilean numeric format without abbreviations or changes to their numeric value', () => {
  const original = 1.09 / (0.000001 / 360);
  assert.equal(formatPlanningDays(original, 0), '392.400.000');
  assert.equal(formatPlanningDays(-original, 0), '-392.400.000');
  assert.equal(formatPlanningDays(1_000_000, 0), '1.000.000');
  assert.equal(formatPlanningDays(999_999, 0), '999.999');
  assert.equal(formatPlanningDays(-33765.660377, 0), '-33.766');
  assert.equal(formatPlanningDays(393.123), '393,12');
  assert.equal(formatPlanningDays(393.123, 0), '393');
  assert.equal(formatPlanningDays(393.123, 2), '393,12');
  assert.equal(formatPlanningDays(0, 0), '0');
  assert.equal(original, 1.09 / (0.000001 / 360));
});
