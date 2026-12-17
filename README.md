# 🌙 Night Shift — Dependency Night Watch

**AI agents that update your dependencies while you sleep.**
Built with [Tirion](https://www.sonarsource.com/) (Sonar's coding agent) and [Omega](https://github.com/future-agi/omega) (Future AGI's agent framework) for the **Night Shift** hackathon by WeMakeDevs.

> Pick a boring developer chore. Build a small team of agents that does it overnight. Wake up to work that holds up.

---

## What it does

Every project has dependencies that quietly go stale. Updating them is boring, so it never happens — until something breaks at the worst moment.

Dependency Night Watch gives that job to a small crew of agents:

1. **Scout** scans the repo (`npm outdated`) and decides what is safe to update unattended.
   Patch and minor versions are safe. **Majors are held back for a human.**
2. **Fixer** hands one package at a time to **Tirion**, which makes the change and fixes what breaks.
3. **Checks** run the test suite and the build. Nothing moves forward unless both pass.
4. **Pull request** opens only after the checks are green — SonarQube gates it on the way in.
5. **Reporter** leaves a morning report: what changed, what passed, what failed, what needs you.

One package at a time. Every step checkpointed. Nothing merged without you.

---

## Why it holds up in the morning

The hard part of overnight agents is trusting what they did while nobody was watching.

- **Checkpointed workflows.** Omega saves a checkpoint after every superstep. Kill the process at 03:12 and start it again: it resumes at the same package, from the same step. It does not start over, and it does not re-run finished work.
- **Gated on evidence.** A package only counts as done when `npm test` **and** `npm run build` pass. Failures are reported honestly, never hidden.
- **Majors are never auto-applied.** Breaking changes get flagged in the report and left for you.
- **Every action is logged.** `runs/night-shift-<id>.jsonl` and a human-readable `.log` record each step with timestamps.
- **SonarQube gates the merge.** The workflow runs the quality gate on every PR; the report links to each one.

---

## Quick start

```bash
git clone https://github.com/arcange9/night-shift-dependency-watch.git
cd night-shift-dependency-watch
npm install

# dry run against any repo: scan, plan, simulate the updates, write the report
node src/night-shift.mjs run --repo ../your-project --dry-run --hours 0.1
```

The morning report lands in `.night-shift/morning-report.md`.

### A real shift

```bash
cp .env.example .env      # set TARGET_REPO, and optionally your model + Tirion
bash scripts/overnight.sh # runs for 6 hours, then writes the report
```

---

## The pull-the-plug test

```bash
bash scripts/demo-pull-the-plug.sh ../your-project
```

It starts a shift, kills it with `SIGKILL` in the middle of a package, shows the checkpoint that survived, then resumes. The agents continue from where they stopped.

```
1) Starting the shift...
2) Pulling the plug (kill -9 4242)...
3) What survived on disk:
   phase      : running
   completed  : (none yet)
   in flight  : lodash at step start
   checkpoint files:
     .night-shift-demo/checkpoint-lodash.json
4) Resuming...
   ... 1 package updated and verified
```

---

## How it works

```
┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│    SCOUT     │────▶│    FIXER     │────▶│   REPORTER   │
│ npm outdated │     │   Tirion     │     │  morning.md  │
│ majors held  │     │  + checks    │     │  + PR links  │
└──────────────┘     └──────────────┘     └──────────────┘
        │                    │
        ▼                    ▼
┌─────────────────────────────────────────────┐
│  OMEGA WORKFLOWS  (checkpoint after step)   │
│  plan ─▶ update[pkg] ─▶ checks ─▶ PR        │
└─────────────────────────────────────────────┘
```

Two Omega workflows:

| Workflow | Steps | Purpose |
|---|---|---|
| `dependency-plan` | input → scan → scout agent → plan | decide what is safe tonight |
| `dependency-update` | input → Tirion → checks → PR | update one package, gated |
| `morning-report` | input → reporter agent → report | write the handover |

State lives in `.night-shift/state.json` (atomic writes: temp file + rename) and checkpoints in `checkpoint-<package>.json`.

---

## Commands

| Command | What it does |
|---|---|
| `npm start -- --repo ../app` | run a night shift |
| `npm run resume` | continue an interrupted shift |
| `npm run status` | show plan, progress, failures |
| `npm run report` | rebuild the morning report |
| `npm test` | 11 tests: state, planning, report honesty |
| `npm run demo` | the pull-the-plug demonstration |

Options: `--repo`, `--hours`, `--dry-run`, `--tool-delay`, `--run-dir`.

---

## Configuration

| Variable | Purpose |
|---|---|
| `TARGET_REPO` | the project the agents work on |
| `TIRION_BIN` | path to the Tirion CLI (default: `tirion` on PATH) |
| `SHIFT_HOURS` | how long the shift stays awake (default: 6) |
| `OMEGA_LIVE_MODEL` + provider key | run the agents on a live model instead of the scripted one |
| `SONAR_TOKEN` | repository secret for the SonarQube workflow |

Without a model key the agents run with scripted models — fully functional for the demo and CI, and honest about it in the report.

---

## Safety

- Package names are validated against a strict pattern before any shell call.
- Commands are fixed shapes (`npm test`, `npm run build`, `git`, `gh`) — never built from registry strings.
- Majors are never applied automatically.
- Nothing is merged: PRs wait for a human.
- Dry-run mode changes nothing.

---

## Tests

```bash
npm test
```

11 tests covering atomic state writes, checkpoint resume logic, major-version gating, package-name validation, and the report's honesty rules (it must never claim a merge happened).

---

## License

MIT — see [LICENSE](LICENSE).

*Built for the Night Shift hackathon, December 2026. Designed by Mukamyi Izere Arcange.*
