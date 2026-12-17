/**
 * Timestamped run log. Every agent action lands here as JSONL so the morning
 * report, the demo, and the hackathon's "6 hours of autonomous work" evidence
 * all read from the same source of truth.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function runsDir(root = '.') { return join(root, 'runs'); }

export function createLogger({ root = '.', runId = new Date().toISOString().replace(/[:.]/g, '-') } = {}) {
  const dir = runsDir(root);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `night-shift-${runId}.jsonl`);
  const human = join(dir, `night-shift-${runId}.log`);

  function emit(level, event, data = {}) {
    const entry = { at: new Date().toISOString(), level, event, ...data };
    appendFileSync(file, JSON.stringify(entry) + '\n');
    const extra = Object.entries(data)
      .map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : v}`)
      .join(' ');
    appendFileSync(human, `${entry.at} ${level.toUpperCase().padEnd(5)} ${event}${extra ? ' ' + extra : ''}\n`);
    return entry;
  }

  return {
    file,
    human,
    info: (event, data) => emit('info', event, data),
    warn: (event, data) => emit('warn', event, data),
    error: (event, data) => emit('error', event, data),
    step: (event, data) => emit('step', event, data)
  };
}

export function readLog(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

export function findLatestRun(root = '.') {
  const dir = runsDir(root);
  if (!existsSync(dir)) return null;
  const files = readFileSync ? [] : [];
  return null;
}
