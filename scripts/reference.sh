#!/bin/bash
# scripts/reference.sh
set -euo pipefail

REF_REPO="../stationbreaktv"
REF_COMMIT="$(cat REFERENCE_COMMIT)"

if [ ! -d "$REF_REPO" ]; then
    echo "Cloning reference repository..."
    git clone https://github.com/StationBreak/stationbreaktv.git "$REF_REPO"
fi

cd "$REF_REPO"
git fetch
git checkout "$REF_COMMIT"
echo "Checked out commit $REF_COMMIT in $REF_REPO"
