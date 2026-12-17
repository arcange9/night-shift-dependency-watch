/**
 * The morning report: what happened while nobody was watching.
 * Built from the run state, so it stays honest even if the process was killed
 * and resumed overnight.
 */
export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '0m';
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return h ? `${h}h ${m}m` : `${m}m`;
}

export function buildMorningReport(state, { now = new Date() } = {}) {
  const started = new Date(state.startedAt);
  const ended = new Date(state.updatedAt || now);
  const duration = formatDuration(ended - started);
  const lines = [];

  lines.push('# Good morning. Here is what happened while you were asleep.');
  lines.push('');
  lines.push(`**Run:** ${state.repo}`);
  lines.push(`**Started:** ${started.toUTCString()}`);
  lines.push(`**Finished:** ${ended.toUTCString()} (${duration})`);
  if (state.dryRun) lines.push('**Mode:** dry run — no packages were changed and no pull requests were opened.');
  lines.push('');
  lines.push(`## The short version`);
  lines.push('');
  lines.push(`- ${state.completed.length} package${state.completed.length === 1 ? '' : 's'} updated and verified`);
  lines.push(`- ${state.approvals.length} pull request${state.approvals.length === 1 ? '' : 's'} waiting for your approval`);
  lines.push(`- ${state.failed.length} update${state.failed.length === 1 ? '' : 's'} failed and need a look`);
  lines.push(`- ${state.skipped.length} held back`);
  lines.push('');

  if (state.completed.length) {
    lines.push('## Updated and verified');
    lines.push('');
    lines.push('| Package | From | To | Result |');
    lines.push('|---|---|---|---|');
    for (const name of state.completed) {
      const p = state.plan.find((x) => x.name === name) || {};
      lines.push(`| ${name} | ${p.from || '?'} | ${p.to || '?'} | tests + build passed |`);
    }
    lines.push('');
  }

  if (state.approvals.length) {
    lines.push('## Needs you');
    lines.push('');
    for (const a of state.approvals) {
      lines.push(`- ${a.package}: ${a.url ? `[open the pull request](${a.url})` : 'pull request opened'}`);
    }
    lines.push('');
  }

  if (state.failed.length) {
    lines.push('## Did not make it');
    lines.push('');
    for (const f of state.failed) {
      lines.push(`- ${f.name}: ${f.reason}`);
    }
    lines.push('');
  }

  if (state.skipped.length) {
    lines.push('## Held back on purpose');
    lines.push('');
    for (const s of state.skipped) {
      lines.push(`- ${s.name}: ${s.reason}`);
    }
    lines.push('');
  }

  if (state.timeline.length) {
    lines.push('## Timeline');
    lines.push('');
    const shown = state.timeline.slice(-12);
    for (const t of shown) {
      const time = new Date(t.at).toISOString().slice(11, 16);
      lines.push(`- ${time} ${t.event}`);
    }
    if (state.timeline.length > shown.length) {
      lines.push(`- … and ${state.timeline.length - shown.length} earlier events in the run log`);
    }
    lines.push('');
  }

  lines.push('---');
  lines.push('');
  lines.push('_Written by the Night Shift crew. Every change was gated on the test suite and the build; nothing was merged without you._');
  return lines.join('\n');
}
