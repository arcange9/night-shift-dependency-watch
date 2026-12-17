import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMorningReport, formatDuration } from '../src/report.mjs';
import { createState, completePackage } from '../src/state.mjs';

test('report summarises the night honestly', () => {
  const state = createState({ repo: '/repo', hours: 6 });
  state.plan = [{ name: 'lodash', from: '4.17.0', to: '4.18.1', kind: 'minor' }];
  completePackage(state, 'lodash');
  state.approvals.push({ package: 'lodash', url: 'https://example.com/pr/1' });
  const report = buildMorningReport(state);
  assert.match(report, /Good morning/);
  assert.match(report, /1 package updated and verified/);
  assert.match(report, /lodash/);
  assert.match(report, /Needs you/);
  assert.match(report, /nothing was merged without you/);
});

test('report never claims a merge happened', () => {
  const state = createState({ repo: '/repo' });
  const report = buildMorningReport(state);
  // The only allowed mention of merging is the honest disclaimer.
  assert.match(report, /nothing was merged without you/);
  assert.doesNotMatch(report, /merged successfully|has been merged|merge complete/i);
});

test('duration formats hours and minutes', () => {
  assert.equal(formatDuration(3_600_000), '1h 0m');
  assert.equal(formatDuration(90 * 60_000), '1h 30m');
  assert.equal(formatDuration(0), '0m');
});
