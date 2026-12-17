/**
 * The night crew: three Omega agents with narrow jobs.
 *
 *   Scout    reads the dependency scan and decides what is safe to update.
 *   Fixer    hands one package to Tirion and reports what happened.
 *   Reporter writes the morning report from the run log.
 *
 * Keyless by default (a scripted model plays each role). Set OMEGA_LIVE_MODEL
 * to a "<vendor>:<model>" pair and the matching API key to run them live.
 */
import { liveOrScripted } from '@future-agi/omega-core/testing';

export const SCOUT_INSTRUCTIONS =
  'You are the dependency scout. Given an npm outdated report, return the updates that are safe to apply unattended. ' +
  'Patch and minor updates are safe. Major versions are breaking and must be held for a human. ' +
  'Answer with JSON: {"updates":[{"name":"...","from":"...","to":"...","kind":"minor"|"major"}]} and nothing else.';

export const FIXER_INSTRUCTIONS =
  'You are the dependency fixer. You update exactly one package at a time. ' +
  'Call run_tirion with the package and version, then call run_checks. ' +
  'Only call open_pull_request when run_checks reports ok. If checks fail, report the failure and stop.';

export const REPORTER_INSTRUCTIONS =
  'You write the morning report for the engineer who was asleep. ' +
  'Use only the facts you are given. Be short and honest: what changed, what passed, what failed, ' +
  'and what needs a human. Never claim a pull request was merged.';

export function scoutModel() {
  // Scripted scout: read the scan result out of the request and hold back majors.
  const decide = (request) => {
    const last = [...request.messages].reverse().find((m) => m.role === 'user');
    const text = String(last?.content ?? '');
    const match = text.match(/Outdated report:\s*(\{[\s\S]*\})\.?\s*Return the safe updates/);
    let updates = [];
    if (match) {
      try {
        const parsed = JSON.parse(match[1]);
        const plan = Array.isArray(parsed) ? parsed : parsed.plan || [];
        updates = plan.filter((p) => p.kind !== 'major');
      } catch {
        updates = [];
      }
    }
    return { content: JSON.stringify({ updates }) };
  };
  return liveOrScripted({
    scripted: { id: 'scout-scripted', turns: [decide] },
    maxCalls: 1
  });
}

export function fixerModel({ outcome }) {
  return liveOrScripted({
    scripted: {
      id: 'fixer-scripted',
      turns: [() => ({ content: outcome })]
    },
    maxCalls: 1
  });
}

export function reporterModel({ report }) {
  return liveOrScripted({
    scripted: {
      id: 'reporter-scripted',
      turns: [() => ({ content: report })]
    },
    maxCalls: 1
  });
}

export const scoutSpec = (model) => ({
  id: 'scout',
  name: 'Dependency scout',
  instructions: SCOUT_INSTRUCTIONS,
  model: model.id,
  tools: []
});

export const fixerSpec = (model) => ({
  id: 'fixer',
  name: 'Dependency fixer',
  instructions: FIXER_INSTRUCTIONS,
  model: model.id,
  tools: ['run_tirion', 'run_checks', 'open_pull_request']
});

export const reporterSpec = (model) => ({
  id: 'reporter',
  name: 'Morning reporter',
  instructions: REPORTER_INSTRUCTIONS,
  model: model.id,
  tools: []
});
