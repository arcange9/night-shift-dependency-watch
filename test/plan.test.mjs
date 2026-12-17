import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planFromOutdated, assertPackageName } from '../src/tools.mjs';

test('plan holds major versions behind minor ones', () => {
  const plan = planFromOutdated({
    express: { current: '4.17.1', latest: '5.3.0' },
    lodash: { current: '4.17.0', latest: '4.18.1' },
    chalk: { current: '5.0.0', latest: '5.0.0' }
  });
  assert.equal(plan.length, 2);
  assert.equal(plan[0].name, 'lodash');
  assert.equal(plan[0].kind, 'minor');
  assert.equal(plan[1].name, 'express');
  assert.equal(plan[1].kind, 'major');
});

test('plan handles empty and malformed input', () => {
  assert.deepEqual(planFromOutdated(null), []);
  assert.deepEqual(planFromOutdated({}), []);
  assert.deepEqual(planFromOutdated({ x: {} }), []);
});

test('package names are validated before they reach a shell', () => {
  assert.equal(assertPackageName('lodash'), 'lodash');
  assert.equal(assertPackageName('@scope/pkg'), '@scope/pkg');
  for (const bad of ['lodash; echo pwned', 'pkg && curl evil.example', '../../etc/passwd', '', null, 42]) {
    assert.throws(() => assertPackageName(bad), /refusing unsafe package name/);
  }
});
