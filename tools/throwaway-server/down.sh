#!/usr/bin/env bash
# Remove the throwaway container, its network and its working directory.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${here}/lib.sh"

need docker
resolve_dir
dir="${SB_THROWAWAY_DIR}"

# Check the directory before touching anything.
if [[ -e "${dir}" ]]; then
  has_marker "${dir}" || die "refusing to delete ${dir}: it has no ${SB_MARKER} written by up.sh"
  real="$(cd "${dir}" && pwd -P)"
  [[ "${real}" != "/" && "${real}" != "${HOME}" && "${real}" != "${HOME}/" ]] || die "refusing to delete ${real}"
fi

# Only ever the exact names this tool creates.
if docker container inspect "${SB_CONTAINER}" >/dev/null 2>&1; then
  docker rm -f "${SB_CONTAINER}" >/dev/null
  echo "removed container ${SB_CONTAINER}"
fi
if docker network inspect "${SB_NETWORK}" >/dev/null 2>&1; then
  docker network rm "${SB_NETWORK}" >/dev/null
  echo "removed network ${SB_NETWORK}"
fi

if [[ -e "${dir}" ]]; then
  rm -rf -- "${dir}"
  echo "removed ${dir}"
fi
rm -f -- "${SB_POINTER}"
