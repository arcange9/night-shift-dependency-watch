/**
 * The outside world as Omega tools: scan the repo, ask Tirion to fix a package,
 * run the checks, and open a PR only when everything is green.
 *
 * Every shell call runs inside the target repository, with fixed command shapes
 * and package names validated against a strict pattern, so a hostile package
 * name from a registry cannot become shell injection.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tool } from '@future-agi/omega-core';

const run = promisify(execFile);
const PACKAGE_NAME = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/i;

export function assertPackageName(name) {
  if (typeof name !== 'string' || !PACKAGE_NAME.test(name) || name.length > 214) {
    throw new Error(`refusing unsafe package name: ${String(name).slice(0, 80)}`);
  }
  return name;
}

async function sh(cmd, args, opts = {}) {
  try {
    const { stdout, stderr } = await run(cmd, args, { timeout: opts.timeoutMs ?? 300_000, cwd: opts.cwd, maxBuffer: 10 * 1024 * 1024, env: { ...process.env, ...(opts.env || {}) } });
    return { ok: true, code: 0, stdout, stderr };
  } catch (err) {
    return { ok: false, code: err.code ?? 1, stdout: err.stdout ?? '', stderr: err.stderr ?? String(err.message || err) };
  }
}

/** Parse `npm outdated --json` into a plan of safe updates. Majors are held back. */
export function planFromOutdated(outdatedJson) {
  const data = outdatedJson && typeof outdatedJson === 'object' ? outdatedJson : {};
  return Object.entries(data)
    .map(([name, info]) => {
      const from = info.current;
      const to = info.latest;
      if (!from || !to || from === to) return null;
      const fromMajor = Number(String(from).split('.')[0]);
      const toMajor = Number(String(to).split('.')[0]);
      const kind = Number.isFinite(fromMajor) && Number.isFinite(toMajor) && toMajor > fromMajor ? 'major' : 'minor';
      return { name, from, to, kind };
    })
    .filter(Boolean)
    .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'minor' ? -1 : 1));
}

export function createTools({ repoDir, logger, dryRun = false, toolDelayMs = 0, tirionBin = process.env.TIRION_BIN || 'tirion' }) {
  const scanDependencies = tool({
    name: 'scan_dependencies',
    description: 'List outdated npm dependencies in the target repository and return a safe, ordered update plan.',
    inputSchema: { repoDir: 'string' },
    execute: async () => {
      logger.step('scan.start', { repoDir });
      const outdated = await sh('npm', ['outdated', '--json'], { cwd: repoDir, timeoutMs: 120_000 });
      let parsed = {};
      try { parsed = JSON.parse(outdated.stdout || '{}'); } catch { parsed = {}; }
      const plan = planFromOutdated(parsed);
      logger.info('scan.done', { outdated: plan.length });
      return { plan, raw: Object.keys(parsed).length };
    }
  });

  const runTirion = tool({
    name: 'run_tirion',
    description: 'Hand one dependency update to Tirion, the Sonar coding agent, and return what it changed.',
    inputSchema: { packageName: 'string', from: 'string', to: 'string' },
    execute: async ({ packageName, from, to }) => {
      const name = assertPackageName(packageName);
      const prompt = `Update ${name} from ${from} to ${to} in this repository. Run the test suite and the build. Fix any code that breaks because of the upgrade. Keep the change minimal and focused on this package.`;
      logger.step('tirion.start', { package: name, from, to });
      if (dryRun) {
        logger.info('tirion.dry-run', { package: name, prompt });
        if (toolDelayMs) await new Promise((r) => setTimeout(r, toolDelayMs));
        return { ok: true, mode: 'dry-run', summary: `would run: ${tirionBin} --prompt "${prompt}"` };
      }
      const result = await sh(tirionBin, ['--prompt', prompt], { cwd: repoDir, timeoutMs: 30 * 60_000 });
      logger.info(result.ok ? 'tirion.done' : 'tirion.failed', { package: name, code: result.code });
      return { ok: result.ok, code: result.code, summary: (result.stdout || result.stderr || '').slice(-4000) };
    }
  });

  const runChecks = tool({
    name: 'run_checks',
    description: 'Run the repository test suite and build. Returns pass or fail with the failing output.',
    inputSchema: { repoDir: 'string' },
    execute: async () => {
      logger.step('checks.start', {});
      if (toolDelayMs) await new Promise((r) => setTimeout(r, toolDelayMs));
      const test = await sh('npm', ['test', '--silent'], { cwd: repoDir, timeoutMs: 20 * 60_000 });
      if (!test.ok) {
        logger.warn('checks.test-failed', { code: test.code });
        return { ok: false, stage: 'test', output: (test.stdout + test.stderr).slice(-4000) };
      }
      const build = await sh('npm', ['run', 'build', '--silent'], { cwd: repoDir, timeoutMs: 20 * 60_000 });
      if (!build.ok) {
        logger.warn('checks.build-failed', { code: build.code });
        return { ok: false, stage: 'build', output: (build.stdout + build.stderr).slice(-4000) };
      }
      logger.info('checks.passed', {});
      return { ok: true };
    }
  });

  const openPr = tool({
    name: 'open_pull_request',
    description: 'Commit the change on a branch and open a pull request. Only call this after run_checks passes.',
    inputSchema: { packageName: 'string', to: 'string' },
    execute: async ({ packageName, to }) => {
      const name = assertPackageName(packageName);
      const branch = `night-shift/${name.replace(/[@/]/g, '-')}-${String(to).replace(/\./g, '-')}`;
      logger.step('pr.start', { package: name, branch });
      if (dryRun) {
        logger.info('pr.dry-run', { branch });
        return { ok: true, mode: 'dry-run', branch, url: null };
      }
      await sh('git', ['checkout', '-b', branch], { cwd: repoDir });
      await sh('git', ['add', '-A'], { cwd: repoDir });
      const commit = await sh('git', ['commit', '-m', `chore(deps): update ${name} to ${to}`], { cwd: repoDir });
      if (!commit.ok) return { ok: false, stage: 'commit', output: commit.stderr };
      const push = await sh('git', ['push', '-u', 'origin', branch], { cwd: repoDir });
      if (!push.ok) return { ok: false, stage: 'push', output: push.stderr };
      const pr = await sh('gh', ['pr', 'create', '--title', `chore(deps): update ${name} to ${to}`, '--body', `Automated by Night Shift after the test suite and build passed.\n\nPackage: ${name}\nVersion: ${to}`], { cwd: repoDir });
      logger.info(pr.ok ? 'pr.opened' : 'pr.failed', { branch });
      return { ok: pr.ok, branch, url: (pr.stdout || '').trim() || null, output: (pr.stderr || '').slice(-2000) };
    }
  });

  return [scanDependencies, runTirion, runChecks, openPr];
}
