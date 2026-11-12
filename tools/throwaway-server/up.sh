#!/usr/bin/env bash
# Start a throwaway Jellyfin 12 container with empty config/cache/media directories.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${here}/lib.sh"

need docker
need curl

# Never use an image that is not already local: no pulls, ever.
docker image inspect "${SB_IMAGE}" >/dev/null 2>&1 ||
  die "image ${SB_IMAGE} is not present locally (this tool never pulls); set SB_JELLYFIN_IMAGE to a local Jellyfin 12 tag"

docker container inspect "${SB_CONTAINER}" >/dev/null 2>&1 &&
  die "container ${SB_CONTAINER} already exists; run down.sh first"
if curl -s -o /dev/null --max-time 2 "http://127.0.0.1:${SB_PORT}/" 2>/dev/null; then
  die "something already answers on port ${SB_PORT}; set SB_PORT to a free port"
fi

# Pick the working directory. It must never be inside the repository.
repo_root="$(git -C "${here}" rev-parse --show-toplevel 2>/dev/null || true)"
if [[ -n "${SB_THROWAWAY_DIR:-}" ]]; then
  [[ "${SB_THROWAWAY_DIR}" == /* ]] || die "SB_THROWAWAY_DIR must be an absolute path"
  if [[ -e "${SB_THROWAWAY_DIR}" ]]; then
    [[ -d "${SB_THROWAWAY_DIR}" && ! -L "${SB_THROWAWAY_DIR}" ]] || die "${SB_THROWAWAY_DIR} is not a plain directory"
    [[ -z "$(ls -A "${SB_THROWAWAY_DIR}")" ]] || die "${SB_THROWAWAY_DIR} exists and is not empty"
  else
    mkdir -p "${SB_THROWAWAY_DIR}"
  fi
else
  SB_THROWAWAY_DIR="$(mktemp -d -t sb-throwaway.XXXXXXXX)"
fi
SB_THROWAWAY_DIR="$(cd "${SB_THROWAWAY_DIR}" && pwd -P)"
if [[ -n "${repo_root}" && ( "${SB_THROWAWAY_DIR}" == "${repo_root}" || "${SB_THROWAWAY_DIR}" == "${repo_root}"/* ) ]]; then
  die "working directory must not be inside the repository"
fi
chmod 700 "${SB_THROWAWAY_DIR}"
mkdir -p "${SB_THROWAWAY_DIR}"/{config,cache,media}
printf '%s\ncontainer=%s\n' "${SB_MARKER_TAG}" "${SB_CONTAINER}" >"${SB_THROWAWAY_DIR}/${SB_MARKER}"

mkdir -p "${SB_STATE_DIR}"
printf '%s' "${SB_THROWAWAY_DIR}" >"${SB_POINTER}"

if [[ "${SB_BIND}" != "127.0.0.1" ]]; then
  echo "warning: publishing on ${SB_BIND}:${SB_PORT}, reachable beyond this machine. Synthetic data only; stop it with down.sh when done." >&2
fi

docker network create "${SB_NETWORK}" >/dev/null
# Software transcoding only: no --gpus, no --device. Watchtower is told to leave it alone.
docker run -d \
  --pull=never \
  --name "${SB_CONTAINER}" \
  --network "${SB_NETWORK}" \
  --label "com.centurylinklabs.watchtower.enable=false" \
  --label "sb-throwaway=1" \
  --user "$(id -u):$(id -g)" \
  --restart no \
  --memory 3g \
  --cpus 4 \
  -p "${SB_BIND}:${SB_PORT}:8096" \
  -v "${SB_THROWAWAY_DIR}/config:/config" \
  -v "${SB_THROWAWAY_DIR}/cache:/cache" \
  -v "${SB_THROWAWAY_DIR}/media:/media:ro" \
  "${SB_IMAGE}" >/dev/null

url="$(sb_url)"
echo "waiting for ${url}/health ..."
for _ in $(seq 1 90); do
  if [[ "$(curl -fsS --max-time 3 "${url}/health" 2>/dev/null || true)" == "Healthy" ]]; then
    echo "up: ${SB_CONTAINER} (${SB_IMAGE}) at ${url}"
    echo "SB_THROWAWAY_DIR=${SB_THROWAWAY_DIR}"
    exit 0
  fi
  sleep 2
done
docker logs --tail 30 "${SB_CONTAINER}" >&2 || true
die "server did not become healthy within 180 s"
