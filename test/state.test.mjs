import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createState, saveState, loadState, nextPackage, completePackage, markStep, statePath } from '../src/state.mjs';

test('state round-trips through disk', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ns-state-'));
  const state = createState({ repo: '/repo', hours: 6 });
  state.plan = [{ name: 'lodash', from: '4.17.0', to: '4.18.1', kind: 'minor' }];
  saveState(dir, state);
  const loaded = loadState(dir);
  assert.equal(loaded.repo, '/repo');
  assert.equal(loaded.plan.length, 1);
});

test('save is atomic: no tmp file left behind', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ns-atomic-'));
  saveState(dir, createState({ repo: '/repo' }));
  assert.equal(existsSync(statePath(dir) + '.tmp'), false);
});

test('nextPackage skips completed, skipped and failed', () => {
  const state = createState({ repo: '/repo' });
  state.plan = [
    { name: 'a', from: '1.0.0', to: '1.0.1', kind: 'minor' },
    { name: 'b', from: '1.0.0', to: '2.0.0', kind: 'major' },
    { name: 'c', from: '1.0.0', to: '1.0.2', kind: 'minor' }
  ];
  completePackage(state, 'a');
  state.failed.push({ name: 'b', reason: 'checks failed' });
  assert.equal(nextPackage(state).name, 'c');
});

test('markStep records the current package and a timeline entry', () => {
  const state = createState({ repo: '/repo' });
  markStep(state, 'lodash', 'start');
  assert.deepEqual(state.current, { name: 'lodash', step: 'start' });
  assert.equal(state.timeline.length, 1);
});

test('loadState returns null when no run exists', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ns-empty-'));
  assert.equal(loadState(dir), null);
});
