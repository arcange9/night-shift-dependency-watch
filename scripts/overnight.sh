#!/usr/bin/env bash
# The real thing: a six-hour shift against your repository.
#
#   1. edit .env with TARGET_REPO and (optionally) your model + Tirion settings
#   2. run this from the project root
#   3. wake up to .night-shift/morning-report.md
set -euo pipefail
[ -f .env ] && set -a && . ./.env && set +a

TARGET="${TARGET_REPO:-.}"
HOURS="${SHIFT_HOURS:-6}"

echo "Night Shift starting: $TARGET for ${HOURS}h"
echo "Report will land in .night-shift/morning-report.md"
node src/night-shift.mjs run --repo "$TARGET" --hours "$HOURS" --run-dir .night-shift
