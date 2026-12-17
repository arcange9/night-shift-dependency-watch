#!/usr/bin/env bash
# The hackathon's pull-the-plug test, as a script.
#
#   1. start a night shift against the target repo
#   2. kill -9 it in the middle of a package
#   3. show the saved checkpoint
#   4. resume: the agents continue from where they stopped, they do not start over
#
# Usage: bash scripts/demo-pull-the-plug.sh [target-repo]
set -euo pipefail

TARGET="${1:-.}"
RUN_DIR="${RUN_DIR:-.night-shift-demo}"

echo "== Night Shift: pull-the-plug demo =="
echo "target: $TARGET"
echo ""

echo "1) Starting the shift (slow mode so we can catch it mid-package)..."
node src/night-shift.mjs run --repo "$TARGET" --dry-run --hours 0.05 --tool-delay 4000 --run-dir "$RUN_DIR" > /tmp/night-shift-demo.log 2>&1 &
PID=$!
sleep 6

echo "2) Pulling the plug (kill -9 $PID)..."
kill -9 "$PID" 2>/dev/null || true
sleep 1

echo ""
echo "3) What survived on disk:"
node -e "
const { loadState } = await import('./src/state.mjs');
const s = loadState('$RUN_DIR');
console.log('   phase      :', s.phase);
console.log('   completed  :', s.completed.join(', ') || '(none yet)');
console.log('   in flight  :', s.current ? s.current.name + ' at step ' + s.current.step : '(none)');
"
echo ""
echo "   checkpoint files:"
ls "$RUN_DIR"/checkpoint-*.json 2>/dev/null | sed 's/^/     /' || echo "     (none)"

echo ""
echo "4) Resuming..."
node src/night-shift.mjs resume --repo "$TARGET" --dry-run --tool-delay 200 --run-dir "$RUN_DIR" 2>/dev/null | head -30

echo ""
echo "== Done. The agents continued from the checkpoint instead of starting over. =="
