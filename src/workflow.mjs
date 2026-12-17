/**
 * Two Omega workflows.
 *
 *   planWorkflow    scans the repo and lets the scout decide what is safe.
 *   updateWorkflow  one package: Tirion fixes it, checks must pass, then a PR opens.
 *
 * Every superstep emits a checkpoint; the orchestrator saves it to disk before
 * the next step starts, so a SIGKILL resumes instead of restarting.
 */
import { agentStep, defineWorkflow, inputStep, outputStep, toolStep } from '@future-agi/omega-core';
import { fixerSpec, scoutSpec } from './agents.mjs';

export function planWorkflow(model) {
  return defineWorkflow({
    id: 'dependency-plan',
    name: 'Plan the night shift',
    steps: [
      inputStep(),
      toolStep('scan', 'scan_dependencies', { arguments: { repoDir: '{{input.repoDir}}' } }),
      agentStep('decide', scoutSpec(model), {
        input:
          'Outdated report: {{nodes.scan.content}}. ' +
          'Return the safe updates as JSON with keys name, from, to, kind.'
      }),
      outputStep('plan', { inputFrom: 'nodes.decide.content' })
    ]
  }).workflow;
}

export function updateWorkflow(model) {
  return defineWorkflow({
    id: 'dependency-update',
    name: 'Update one dependency',
    steps: [
      inputStep(),
      toolStep('tirion', 'run_tirion', {
        arguments: { packageName: '{{input.packageName}}', from: '{{input.from}}', to: '{{input.to}}' },
        retry: { maxAttempts: 2, backoffMs: 500 }
      }),
      toolStep('checks', 'run_checks', { arguments: { repoDir: '{{input.repoDir}}' } }),
      toolStep('pull_request', 'open_pull_request', {
        arguments: { packageName: '{{input.packageName}}', to: '{{input.to}}' }
      }),
      outputStep('result', { inputFrom: 'nodes.pull_request.content' })
    ]
  }).workflow;
}

export function reportWorkflow(model) {
  return defineWorkflow({
    id: 'morning-report',
    name: 'Write the morning report',
    steps: [
      inputStep(),
      agentStep('write', { ...model, tools: [] }, { input: 'Facts from the night: {{input.facts}}' }),
      outputStep('report', { inputFrom: 'nodes.write.content' })
    ]
  }).workflow;
}

export function fixerAgent(model) {
  return fixerSpec(model);
}
