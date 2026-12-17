#!/usr/bin/env node
/**
 * Night Shift — Dependency Night Watch.
 *
 * The orchestrator: scan, plan, update one package at a time through Tirion,
 * gate every change on the test suite and build, and leave a morning report.
 *
 * Crash-safe by design: state and checkpoints are written atomically after every
 * step, so killing the process at 03:12 and starting it again continues from the
 * same package instead of starting over.
 *
 *   node src/night-shift.mjs run --repo ../some-project --hours 6
 *   node src/night-shift.mjs resume --repo ../some-project
 *   node src/night-shift.mjs status
 *   node src/night-shift.mjs report
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry } from '@future-agi/omega-core';
import { createTools } from './tools.mjs';
import { createLogger } from './runlog.mjs';
import { planWorkflow, updateWorkflow, reportWorkflow } from './workflow.mjs';
import { scoutModel, reporterModel, scoutSpec } from './agents.mjs';
import { createState, loadState, saveState, markStep, completePackage, nextPackage, statePath } from './state.mjs';
import { buildMorningReport } from './report.mjs';

function parseArgs(argv) {
  const [command = 'run', ...rest] = argv;
  const opts = { command, repo: process.cwd(), hours: 6, hoursGiven: false, dryRun: false, stepDelayMs: 0, runDir: '.night-shift' };
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === '--repo') opts.repo = rest[++i];
    else if (arg === '--hours') { opts.hours = Number(rest[++i]); opts.hoursGiven = true; }
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--step-delay') opts.stepDelayMs = Number(rest[++i]);
    else if (arg === '--tool-delay') opts.toolDelayMs = Number(rest[++i]);
    else if (arg === '--run-dir') opts.runDir = rest[++i];
  }
  opts.repo = resolve(opts.repo);
  opts.runDir = resolve(opts.runDir);
  return opts;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function checkpointSaver(runDir, packageName) {
  return (event) => {
    if (event.kind !== 'workflow.checkpointed') return;
    mkdirSync(runDir, { recursive: true });
    const file = join(runDir, `checkpoint-${packageName.replace(/[@/]/g, '-')}.json`);
    const tmp = file + '.tmp';
    writeFileSync(tmp, JSON.stringify({ workflowRunId: event.workflowRunId, checkpoint: event.checkpoint }));
    renameSync(tmp, file);
  };
}

function makeRunner({ repoDir, logger, dryRun, agents = [], model, toolDelayMs = 0, onEvent }) {
  const tools = new ToolRegistry();
  for (const def of createTools({ repoDir, logger, dryRun, toolDelayMs })) tools.register(def);
  const providers = new ProviderRegistry();
  if (model) providers.register(model);
  const options = { runtime: new OmegaRuntime({ tools, providers }), agents };
  if (onEvent) options.onEvent = onEvent;
  return new AgentWorkflowRunner(options);
}

async function runPlan({ repoDir, logger, dryRun, runDir, stepDelayMs }) {
  const model = scoutModel();
  const runner = makeRunner({ repoDir, logger, dryRun, agents: [scoutSpec(model)], model });
  const result = await runner.run(planWorkflow(model), { input: { repoDir } });
  if (stepDelayMs) await sleep(stepDelayMs);
  const content = result.output;
  let parsed;
  try {
    parsed = typeof content === 'string' ? JSON.parse(content) : content;
  } catch {
    parsed = { updates: [] };
  }
  const updates = Array.isArray(parsed?.updates) ? parsed.updates : [];
  logger.info('plan.ready', { count: updates.length });
  return updates;
}

async function runUpdate({ repoDir, logger, dryRun, runDir, pkg, stepDelayMs, toolDelayMs }) {
  const model = scoutModel(); // the update workflow is tool-driven
  const saver = checkpointSaver(runDir, pkg.name);
  const runner = makeRunner({ repoDir, logger, dryRun, toolDelayMs, onEvent: saver });
  const result = await runner.run(
    updateWorkflow(model),
    { input: { repoDir, packageName: pkg.name, from: pkg.from, to: pkg.to } }
  );
  if (stepDelayMs) await sleep(stepDelayMs);
  return result;
}

async function runNight(opts) {
  const { repoDir = opts.repo, logger } = opts;
  const runDir = opts.runDir;
  mkdirSync(runDir, { recursive: true });
  let state = loadState(runDir);
  const resuming = Boolean(state && state.phase !== 'complete');

  if (!state) {
    state = createState({ repo: opts.repo, hours: opts.hours, dryRun: opts.dryRun });
    saveState(runDir, state);
  }

  logger.info(resuming ? 'night.resume' : 'night.start', {
    repo: state.repo,
    hours: state.hours,
    dryRun: state.dryRun,
    completed: state.completed.length,
    current: state.current ? state.current.name : null
  });

  if (!state.plan.length) {
    const plan = await runPlan({ repoDir, logger, dryRun: state.dryRun, runDir, stepDelayMs: opts.stepDelayMs });
    state.plan = plan;
    state.phase = 'running';
    saveState(runDir, state);
  }

  const effectiveHours = opts.hoursGiven ? opts.hours : (resuming ? 0 : state.hours);
  const deadline = Date.now() + (effectiveHours * 60 * 60 * 1000);
  let processed = 0;

  while (true) {
    const pkg = nextPackage(state);
    if (!pkg) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      // Queue drained but the shift is not over: stay awake like a real overnight watch.
      state.phase = 'idle';
      saveState(runDir, state);
      logger.info('night.idle', { waitingMs: Math.min(remaining, 15 * 60 * 1000) });
      await sleep(Math.min(remaining, 15 * 60 * 1000));
      continue;
    }

    try {
      const isResume = Boolean(state.current && state.current.name === pkg.name);
      markStep(state, pkg.name, isResume ? 'resume' : 'start');
      saveState(runDir, state);
      logger.step('package.start', { package: pkg.name, from: pkg.from, to: pkg.to, kind: pkg.kind });

      const result = await runUpdate({ repoDir, logger, dryRun: state.dryRun, runDir, pkg, stepDelayMs: opts.stepDelayMs, toolDelayMs: opts.toolDelayMs });

      if (result?.status === 'succeeded') {
        completePackage(state, pkg.name);
        const url = result.output?.url || null;
        if (url) state.approvals.push({ package: pkg.name, url });
        saveState(runDir, state);
        logger.info('package.done', { package: pkg.name, pr: url || 'none' });
      } else {
        state.failed.push({ name: pkg.name, reason: result?.error?.message || 'workflow failed' });
        state.current = null;
        saveState(runDir, state);
        logger.warn('package.failed', { package: pkg.name });
      }
      processed += 1;
    } catch (err) {
      state.failed.push({ name: pkg.name, reason: String(err?.message || err) });
      state.current = null;
      saveState(runDir, state);
      logger.error('package.error', { package: pkg.name, message: String(err?.message || err).slice(0, 300) });
    }
  }

  state.phase = 'complete';
  saveState(runDir, state);
  logger.info('night.complete', { processed, completed: state.completed.length, failed: state.failed.length });
  return state;
}

async function writeReport(opts) {
  const state = loadState(opts.runDir);
  if (!state) {
    console.error('No run state found in ' + opts.runDir + '. Run a night shift first.');
    process.exit(1);
  }
  const report = buildMorningReport(state);
  mkdirSync(opts.runDir, { recursive: true });
  const out = join(opts.runDir, 'morning-report.md');
  writeFileSync(out, report);
  console.log(report);
  console.log('\nSaved to ' + out);
  return report;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const logger = createLogger({ root: opts.runDir });
  mkdirSync(opts.runDir, { recursive: true });

  if (opts.command === 'status') {
    const state = loadState(opts.runDir);
    if (!state) { console.log('No run state in ' + opts.runDir); return; }
    console.log(JSON.stringify({
      phase: state.phase,
      startedAt: state.startedAt,
      hours: state.hours,
      planned: state.plan.length,
      completed: state.completed,
      failed: state.failed,
      current: state.current,
      approvals: state.approvals
    }, null, 2));
    return;
  }

  if (opts.command === 'report') { await writeReport(opts); return; }

  if (opts.command === 'run' || opts.command === 'resume') {
    await runNight({ ...opts, logger });
    await writeReport(opts);
    return;
  }

  console.error('Unknown command: ' + opts.command);
  console.error('Use: run | resume | status | report');
  process.exit(1);
}

main().catch((err) => {
  console.error('Night shift crashed: ' + (err?.stack || err));
  process.exit(1);
});
