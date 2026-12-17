/**
 * Atomic run state: plan, progress, and the checkpoint after every step.
 * A kill at any moment leaves either the previous state or the new one, never a
 * half-written file. This is what makes the pull-the-plug test pass.
 */
import { readFileSync, renameSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const STATE_VERSION = 1;

export function createState({ repo, hours = 6, dryRun = false, startedAt = new Date().toISOString() }) {
  return {
    version: STATE_VERSION,
    repo,
    hours,
    dryRun,
    startedAt,
    updatedAt: startedAt,
    phase: 'planned',
    plan: [],
    completed: [],
    skipped: [],
    failed: [],
    current: null,
    approvals: [],
    timeline: []
  };
}

export function statePath(dir) { return join(dir, 'state.json'); }

export function loadState(dir) {
  const p = statePath(dir);
  if (!existsSync(p)) return null;
  const raw = JSON.parse(readFileSync(p, 'utf8'));
  if (raw.version !== STATE_VERSION) throw new Error('state version mismatch: ' + raw.version);
  return raw;
}

export function saveState(dir, state) {
  mkdirSync(dir, { recursive: true });
  state.updatedAt = new Date().toISOString();
  const tmp = statePath(dir) + '.tmp';
  writeFileSync(tmp, JSON.stringify(state, null, 2));
  renameSync(tmp, statePath(dir));
  return state;
}

export function markStep(state, packageName, step) {
  state.current = { name: packageName, step };
  state.timeline.push({ at: new Date().toISOString(), event: step + ' ' + packageName });
  return state;
}

export function completePackage(state, packageName) {
  state.completed.push(packageName);
  state.current = null;
  state.timeline.push({ at: new Date().toISOString(), event: 'done ' + packageName });
  return state;
}

export function nextPackage(state) {
  const done = new Set([...state.completed, ...state.skipped.map((s) => s.name), ...state.failed.map((f) => f.name)]);
  return state.plan.find((p) => !done.has(p.name)) || null;
}
