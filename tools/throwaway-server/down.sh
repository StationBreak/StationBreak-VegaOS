#!/usr/bin/env bash
# Remove the throwaway container, its network and its working directory.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${here}/lib.sh"

need docker
resolve_dir # marker, nonce, ownership, not in repo, not / or $HOME
real="${SB_THROWAWAY_DIR}"

# Check every object before removing any of them.
have_container=0
have_network=0
if docker container inspect "${SB_CONTAINER}" >/dev/null 2>&1; then
  container_labelled || die "container ${SB_CONTAINER} lacks the sb-throwaway=1 label; not removing anything"
  have_container=1
fi
if docker network inspect "${SB_NETWORK}" >/dev/null 2>&1; then
  network_labelled || die "network ${SB_NETWORK} lacks the sb-throwaway=1 label; not removing anything"
  have_network=1
fi

if [[ "${have_container}" == 1 ]]; then
  docker rm -f "${SB_CONTAINER}" >/dev/null
  echo "removed container ${SB_CONTAINER}"
fi
if [[ "${have_network}" == 1 ]]; then
  docker network rm "${SB_NETWORK}" >/dev/null
  echo "removed network ${SB_NETWORK}"
fi
rm -rf -- "${real}"
echo "removed ${real}"
rm -f -- "${SB_POINTER}"
