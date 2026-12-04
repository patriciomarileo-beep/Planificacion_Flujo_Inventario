import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
    try { return next(specifier + '.ts', context); } catch { /* normal resolution */ }
  }
  return next(specifier, context);
} });
const { createCompanyAccessReader, COMPANY_ACCESS_QUERY } = await import('./company-access.ts');
const { COMPANY_ROLES, resolveCompanyUser, canAccessBrand, canEditCompanyData, accessScope } = await import('./company-policy.ts');
process.env.ALLOWED_EMAIL_DOMAIN = 'forus.cl';
const email = 'user@forus.cl';
const row = (role = 'ADMINISTRADOR', active = 1, personId = '123') => ({ personId, active, role });
function fixture() {
  const state = { now: 0, version: 'v1', projectVersion: 'p1', queries: 0, metadata: 0, rows: [row()], fail: false, metadataFail: false, changeDuringRead: false };
  const client = {
    dataset(name, options) {
      assert.equal(name, 'Planificacion'); assert.equal(options.projectId, 'forus-cl-planificacion');
      return { table(name) { assert.ok(['ft_cl_planificacion_TB_STG_CL_TALANA_PERSONA', 'ft_cl_planificacion_ROLES_MARCAS_FLUJO_INV'].includes(name)); return { async getMetadata() {
        state.metadata++; if (state.metadataFail) throw new Error('Cannot read metadata');
        const version = name.includes('ROLES_MARCAS') ? state.projectVersion : state.version;
        return [{ lastModifiedTime: version, etag: version }];
      } }; } };
    },
    async query(options) {
      state.queries++; assert.equal(options.params.email, email); assert.equal(options.useQueryCache, false);
      assert.equal(options.maximumBytesBilled, '50000000');
      if (state.fail) throw new Error('Private SDK error with credentials');
      const result = structuredClone(state.rows);
      if (state.changeDuringRead) { state.version = 'v2'; state.rows = [row('ADMINISTRADOR', 0)]; state.changeDuringRead = false; }
      return [result];
    },
  };
  return { state, read: createCompanyAccessReader(client, () => state.now) };
}

test('only the four supported roles with active=1 are eligible', () => {
  for (const role of COMPANY_ROLES) assert.equal(resolveCompanyUser(email, [row(role)]).role, role);
  for (const role of ['ANALISTA FINANCIERO', 'ADMIN', '', null]) assert.equal(resolveCompanyUser(email, [row(role)]), null);
  for (const active of [0, '0', null, true, 2]) assert.equal(resolveCompanyUser(email, [row('ADMINISTRADOR', active)]), null);
  assert.equal(resolveCompanyUser(email, []), null);
  assert.equal(resolveCompanyUser(email, [row(), row('ADMINISTRADOR', 0)]), null);
  assert.equal(resolveCompanyUser(email, [row(), row('ADMINISTRADOR', 1, '456')]), null);
  assert.equal(resolveCompanyUser('user@gmail.com', [row()]), null);
});

test('executives read every brand without gaining edits from either corporate or assigned roles', () => {
  for (const rows of [[row('EJECUTIVO COMERCIAL')], [{ ...row('ADMINISTRADOR'), assignedRole: 'EJECUTIVO COMERCIAL', brands: ['KEDS'] }]]) {
    const user = resolveCompanyUser(email, rows);
    assert.equal(user.role, 'EJECUTIVO COMERCIAL');
    assert.equal(user.allowedBrands, null);
    assert.ok(canAccessBrand(user, 'ROCKFORD'));
    assert.ok(canAccessBrand(user, 'KEDS'));
    assert.equal(canEditCompanyData(user), false);
  }
  for (const role of ['ADMINISTRADOR', 'PLANIFICADOR FINANCIERO', 'ANALISTA COMERCIAL']) assert.equal(canEditCompanyData({ role }), true);
  assert.equal(canEditCompanyData({ role: 'UNKNOWN' }), false);
  assert.equal(resolveCompanyUser(email, [row('EJECUTIVO COMERCIAL', 0)]), null);
});

test('a role downgrade invalidates a writable session scope and removes write permissions', async () => {
  const { read, state } = fixture();
  const before = await read(email);
  state.projectVersion = 'p2'; state.now = 6000;
  state.rows = [{ ...row(), assignedRole: 'EJECUTIVO COMERCIAL', brands: [] }];
  const after = await read(email);
  assert.equal(canEditCompanyData(before), true);
  assert.equal(canEditCompanyData(after), false);
  assert.notEqual(accessScope(before), accessScope(after));
});

test('directory lookup is parameterized against mail and never matches personal email or username', async () => {
  assert.match(COMPANY_ACCESS_QUERY, /LOWER\(TRIM\(p.mail\)\) = @email/);
  assert.doesNotMatch(COMPANY_ACCESS_QUERY, /email_personal|username|SELECT \*/);
  const { read, state } = fixture();
  assert.equal((await read(' User@FORUS.CL ')).email, email);
  assert.equal(await read('user@forus.cl.evil.com'), null);
  assert.equal(state.queries, 1);
});

test('project roles override corporate roles but never reactivate an inactive identity', () => {
  const assigned = { ...row('OTRO ROL'), assignedRole: 'ANALISTA COMERCIAL', brands: [' keds ', 'CATERPILLAR', 'KEDS'] };
  const user = resolveCompanyUser(email, [assigned]);
  assert.equal(user.role, 'ANALISTA COMERCIAL');
  assert.deepEqual(user.allowedBrands, ['CATERPILLAR', 'KEDS']);
  assert.ok(canAccessBrand(user, 'keds'));
  assert.equal(canAccessBrand(user, 'ROCKFORD'), false);
  assert.equal(canAccessBrand(user, '__ALL_BRANDS__'), false);
  assert.equal(resolveCompanyUser(email, [{ ...assigned, active: 0 }]), null);
  assert.equal(resolveCompanyUser(email, [{ ...assigned, assignedRole: 'ADMIN' }]), null);
  assert.equal(resolveCompanyUser(email, [assigned, { ...assigned, assignedRole: 'ADMINISTRADOR' }]), null);
  assert.equal(resolveCompanyUser(email, [{ ...assigned, brands: ['__ALL_BRANDS__'] }]), null);
  const unassigned = resolveCompanyUser(email, [row('ANALISTA COMERCIAL')]);
  assert.deepEqual(unassigned.allowedBrands, []);
  assert.equal(canAccessBrand(unassigned, 'KEDS'), false);
  assert.equal(resolveCompanyUser(email, [row('ADMINISTRADOR')]).allowedBrands, null);
});

test('permission updates invalidate access and its browser scope without changing Talana', async () => {
  const { read, state } = fixture();
  state.rows = [{ ...row(), assignedRole: 'ANALISTA COMERCIAL', brands: ['KEDS'] }];
  const before = await read(email);
  state.projectVersion = 'p2'; state.now = 6000;
  state.rows = [{ ...row(), assignedRole: 'ANALISTA COMERCIAL', brands: ['ROCKFORD'] }];
  const after = await read(email);
  assert.equal(canAccessBrand(after, 'KEDS'), false);
  assert.ok(canAccessBrand(after, 'ROCKFORD'));
  assert.notEqual(accessScope(before), accessScope(after));
});

test('concurrent API checks share a query and unchanged metadata preserves cached access', async () => {
  const { read, state } = fixture();
  await Promise.all(Array.from({ length: 10 }, () => read(email)));
  assert.equal(state.queries, 1);
  state.now = 6000; await read(email);
  assert.equal(state.queries, 1);
  const user = await read(email); user.role = 'OTHER';
  assert.equal((await read(email)).role, 'ADMINISTRADOR');
});

test('deactivation or role revocation invalidates a previously authorized session', async () => {
  const { read, state } = fixture();
  assert.ok(await read(email));
  state.version = 'v2'; state.rows = [row('ADMINISTRADOR', 0)]; state.now = 6000;
  assert.equal(await read(email), null);
  state.version = 'v3'; state.rows = [row('ANALISTA FINANCIERO')]; state.now = 12000;
  assert.equal(await read(email), null);
  state.version = 'v4'; state.rows = [row('ANALISTA COMERCIAL')]; state.now = 18000;
  assert.equal((await read(email)).role, 'ANALISTA COMERCIAL');
});

test('login forces a fresh directory check and changes during query cannot grant stale access', async () => {
  const { read, state } = fixture();
  await read(email); state.rows = [row('ADMINISTRADOR', 0)];
  assert.equal(await read(email, true), null); assert.equal(state.queries, 2);
  const next = fixture(); next.state.changeDuringRead = true;
  assert.equal(await next.read(email), null); assert.equal(next.state.queries, 2);
});

test('directory or metadata errors fail closed without returning cached grants or SDK details', async () => {
  const { read, state } = fixture(); await read(email);
  state.metadataFail = true; state.now = 6000;
  await assert.rejects(read(email), error => !error.message.includes('credentials'));
  state.metadataFail = false; state.fail = true; state.version = 'v2';
  await assert.rejects(read(email, true), /No se pudo validar/);
  state.fail = false;
  assert.ok(await read(email, true));
});
