#!/usr/bin/env bash
# Remove this run's container, network and working directory. Objects are removed only when their
# sb-throwaway.nonce label equals the nonce in the directory's marker; anything else is left alone.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${here}/lib.sh"

need docker
resolve_dir # marker + non-empty nonce, ownership, not in repo, not / or $HOME, pointer nonce if it names this dir
real="${SB_THROWAWAY_DIR}"

if docker container inspect "${SB_CONTAINER}" >/dev/null 2>&1; then
  if container_owned "${SB_NONCE}"; then
    docker rm -f "${SB_CONTAINER}" >/dev/null
    echo "removed container ${SB_CONTAINER}"
  else
    echo "leaving container ${SB_CONTAINER}: it does not belong to this directory's run"
  fi
fi
if docker network inspect "${SB_NETWORK}" >/dev/null 2>&1; then
  if network_owned "${SB_NONCE}"; then
    docker network rm "${SB_NETWORK}" >/dev/null
    echo "removed network ${SB_NETWORK}"
  else
    echo "leaving network ${SB_NETWORK}: it does not belong to this directory's run"
  fi
fi
rm -rf -- "${real}"
echo "removed ${real}"
if [[ "${SB_POINTER_MATCHES}" == 1 ]]; then
  rm -f -- "${SB_POINTER}"
fi
