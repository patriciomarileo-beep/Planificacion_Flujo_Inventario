import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
    try { return next(specifier + '.ts', context); } catch { /* normal resolution */ }
  }
  return next(specifier, context);
} });
const { createProjectAccessStore, parseProjectAssignment } = await import('./project-access-store.ts');
process.env.ALLOWED_EMAIL_DOMAIN = 'forus.cl';
function fixture() {
  const state = { people: [{ personId: '123', name: 'Test User', active: 1, role: 'OTRO' }], assignments: [], writes: [], calls: [] };
  const store = createProjectAccessStore({ async query(options) {
    state.calls.push(options);
    if (options.query.startsWith('BEGIN TRANSACTION')) {
      state.writes.push(options);
      state.assignments = [{ role: options.params.role, brands: options.params.brands, updatedAt: '2026-11-19 12:00:00+00' }];
      return [[]];
    }
    if (options.query.includes('SELECT DISTINCT UPPER(TRIM(MARCA))')) return [[{ brand: 'KEDS' }, { brand: 'ROCKFORD' }]];
    if (options.query.includes('CAST(id_persona')) return [structuredClone(state.people)];
    if (options.query.includes('SELECT ROL AS role')) return [structuredClone(state.assignments)];
    return [[]];
  } });
  return { state, store };
}
const input = { email: 'user@forus.cl', role: 'ANALISTA COMERCIAL', brands: [' keds ', 'KEDS'], expectedUpdatedAt: null };

test('assignable brands use the same Toolbox catalog as the portal brand filter', async () => {
  const { state, store } = fixture();
  assert.deepEqual(await store.brands(), ['KEDS', 'ROCKFORD']);
  assert.match(state.calls[0].query, /TB_CONSOLIDADA_TOOLBOX_CL/);
  assert.doesNotMatch(state.calls[0].query, /TB_PLAN_FLUJO_INVENTARIO/);
});
test('assignment accepts the four roles, corporate email and explicit analyst brands', () => {
  assert.deepEqual(parseProjectAssignment(input).brands, ['KEDS']);
  for (const override of [{ role: 'ADMIN' }, { brands: [] }, { brands: ['__ALL_BRANDS__'] }, { brands: [123] }, { email: 'user@gmail.com' }, { expectedUpdatedAt: 1 }]) {
    assert.throws(() => parseProjectAssignment({ ...input, ...override }));
  }
  assert.deepEqual(parseProjectAssignment({ ...input, role: 'ADMINISTRADOR', brands: [] }).brands, []);
  assert.equal(parseProjectAssignment({ ...input, role: 'EJECUTIVO COMERCIAL', brands: [] }).role, 'EJECUTIVO COMERCIAL');
});

test('an administrator can assign the executive role without restricting its brand access', async () => {
  const { state, store } = fixture();
  const saved = await store.save({ ...input, role: 'EJECUTIVO COMERCIAL', brands: [] }, { email: 'admin@forus.cl', personId: 'test-person', role: 'ADMINISTRADOR' });
  assert.equal(saved.role, 'EJECUTIVO COMERCIAL');
  assert.equal(state.writes[0].params.role, 'EJECUTIVO COMERCIAL');
});
test('one parameterized transaction persists role, brands and audit together', async () => {
  const { state, store } = fixture();
  const saved = await store.save(input, { email: 'admin@forus.cl', personId: 'test-person', role: 'ADMINISTRADOR' });
  assert.equal(saved.role, input.role); assert.deepEqual(saved.brands, ['KEDS']);
  assert.equal(state.writes.length, 1);
  const write = state.writes[0];
  assert.match(write.query, /BEGIN TRANSACTION;[\s\S]+ASSERT[\s\S]+MERGE[\s\S]+COMMIT TRANSACTION/);
  assert.match(write.query, /t.ID_PERSONA = s.id AND t.EMAIL = s.email/);
  assert.match(write.query, /ACTUALIZADO_POR = @actor/);
  assert.equal(write.params.personId, '123'); assert.equal(write.params.actor, 'admin@forus.cl');
  assert.deepEqual(write.types.brands, ['STRING']);
  assert.equal(write.query.includes(input.email), false);
});
test('inactive, ambiguous, stale or unknown-brand assignments cannot write', async () => {
  for (const condition of ['inactive', 'ambiguous', 'stale', 'unknown', 'duplicates']) {
    const { state, store } = fixture();
    if (condition === 'inactive') state.people[0].active = 0;
    if (condition === 'ambiguous') state.people.push({ ...state.people[0], personId: '456' });
    if (condition === 'stale') state.assignments = [{ role: 'ADMINISTRADOR', brands: [], updatedAt: 'new-version' }];
    if (condition === 'duplicates') state.assignments = [{}, {}];
    await assert.rejects(store.save({ ...input, ...(condition === 'unknown' ? { brands: ['OTHER'] } : {}) }, { email: 'admin@forus.cl', personId: 'test-person', role: 'ADMINISTRADOR' }));
    assert.equal(state.writes.length, 0, condition);
  }
});
