import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { forbiddenCalls } from '../../../../tests/fixtures/hybrid-normal-sources.mjs';
import { PlanningHybridPlanControls } from './planning-hybrid-plan-controls.tsx';

// Shallow SSR of the actual Hybrid button; the isolated runner supplies the runtime and status component.
test('GUARDAR distinguishes enabled, blocked and processing cursors without changing Patricio styles', () => {
  const now = Date.now(), expiry = new Date(now + 3600000).toISOString();
  for (const [busy, editable, cursor] of [[false, true, 'pointer'], [false, false, 'not-allowed'], [true, true, 'wait']]) {
    const state = { operation: busy ? 'save' : null, busy, error: null, plan: null, confirmation: null, knownMissing: false,
      simulated: true, replacement: null, savedApplied: null };
    const entry = { sourceConflict: editable ? null : 'Synthetic financial conflict',
      validity: { snapshotCheckedAt: new Date(now - 1000).toISOString(), snapshotExpiresAt: expiry, catalogExpiresAt: expiry },
      session: { draft: null, applied: { version: 1, publicationId: 'synthetic', publicationDomain: 'financial-memory' },
        original: { identity: { brand: 'SYNTHETIC', className: 'CALZADO', year: 2026 }, inventory: {}, indicators: {} } } };
    globalThis.__hybridCursorTestRuntime = { selectedModel: 'hybrid', enabled: true, canPersist: true, editing: true,
      active: { entry, context: 'synthetic' }, planClient: { state: () => state },
      registry: { savedSelected: () => false, existingEditor: () => ({ snapshot: () => ({ pending: false }) }) } };
    const html = renderToStaticMarkup(createElement(PlanningHybridPlanControls));
    assert.match(html, new RegExp('style="cursor:' + cursor + '"'));
    assert.equal(html.includes('aria-busy="true"'), busy);
    assert.equal(html.includes('disabled=""'), busy || !editable);
  }
  delete globalThis.__hybridCursorTestRuntime;
  assert.equal(forbiddenCalls(), 0);
});
