#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
REFERENCE_DIR="$REPO_ROOT/../stationbreaktv"

if [ -d "$REFERENCE_DIR/.git" ]; then
  echo "Fetching latest changes from remote..."
  cd "$REFERENCE_DIR"
  git fetch origin
else
  echo "Cloning repository..."
  cd "$REPO_ROOT/.."
  git clone https://github.com/StationBreak/stationbreaktv.git
  cd "$REFERENCE_DIR"
fi

REFERENCE_COMMIT=$(cat "$REPO_ROOT/REFERENCE_COMMIT")
echo "Checking out commit $REFERENCE_COMMIT..."
git checkout "$REFERENCE_COMMIT"
