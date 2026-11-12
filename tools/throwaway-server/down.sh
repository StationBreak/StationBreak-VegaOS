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

# Refuse to delete a directory holding anything this tool did not put there.
while IFS= read -r entry; do
  case "${entry}" in
    config | cache | media | server.env | server.env.tmp | credentials.env | "${SB_MARKER}" | "${SB_SENTINEL}" | .auth-header.*) ;;
    *) die "refusing to delete ${real}: unexpected entry '${entry}'" ;;
  esac
done < <(find "${real}" -mindepth 1 -maxdepth 1 -printf '%f\n')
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
rm -rf --one-file-system -- "${real}"
echo "removed ${real}"
rm -f -- "${SB_RUNS_DIR}/${SB_NONCE}"
if [[ "${SB_POINTER_MATCHES}" == 1 ]]; then
  rm -f -- "${SB_POINTER}"
fi
