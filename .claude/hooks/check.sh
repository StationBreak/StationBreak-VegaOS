#!/bin/sh
# Stop hook for Claude Code. Lint and typecheck only: no --fix, no format
# writes, no Jest. The full test suite needs the pinned reference checkout
# and is the CI job (see CLAUDE.md). A second Stop caused by this hook exits
# immediately so a failure cannot loop.

input=$(cat || true)
active=$(printf '%s' "$input" | node -e '
let s = "";
process.stdin.on("data", (d) => { s += d; });
process.stdin.on("end", () => {
  try {
    const j = JSON.parse(s);
    process.stdout.write(j.stop_hook_active ? "1" : "0");
  } catch {
    process.stdout.write("0");
  }
});
')
if [ "$active" = "1" ]; then
  exit 0
fi

root="${CLAUDE_PROJECT_DIR:-}"
if [ -z "$root" ]; then
  root=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
fi
cd "$root" || exit 0

fail() {
  echo "$1" >&2
  exit 2
}

npm run lint || fail "Root lint failed (npm run lint)."
npm run build || fail "Package typecheck failed (npm run build)."

if [ -d "$root/app/node_modules" ]; then
  npm --prefix app run lint || fail "App lint failed (npm --prefix app run lint)."
  npm --prefix app run typecheck || fail "App typecheck failed (npm --prefix app run typecheck)."
fi

exit 0
