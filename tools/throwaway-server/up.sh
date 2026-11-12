#!/usr/bin/env bash
# Start a throwaway Jellyfin 12 container with empty config/cache/media directories.
# Always published on 127.0.0.1 during setup; use expose.sh afterwards to publish on a LAN address.
set -euo pipefail
umask 077
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${here}/lib.sh"

need docker
need curl
need jq

bind="${SB_BIND:-127.0.0.1}"
port="${SB_PORT:-18096}"
valid_ipv4 "${bind}" || die "SB_BIND must be a dotted IPv4 address"
[[ "${bind}" == "127.0.0.1" ]] ||
  die "up.sh only publishes on 127.0.0.1 (an unconfigured server must not be reachable from the network); run expose.sh <ip> after configure.sh"
valid_port "${port}" || die "SB_PORT must be a number from 1 to 65535"

resolve_image
docker container inspect "${SB_CONTAINER}" >/dev/null 2>&1 && die "container ${SB_CONTAINER} already exists; run down.sh first"
docker network inspect "${SB_NETWORK}" >/dev/null 2>&1 && die "network ${SB_NETWORK} already exists; run down.sh first"
port_in_use "${bind}" "${port}" && die "something already listens on ${bind}:${port}; set SB_PORT to a free port"

server_major="$(docker version --format '{{.Server.Version}}' 2>/dev/null | cut -d. -f1)"
if [[ ! "${server_major}" =~ ^[0-9]+$ ]] || ((server_major < 28)); then
  echo "warning: Docker Engine ${server_major:-unknown} is older than 28; loopback-published ports may be reachable from the LAN. See README." >&2
fi

# Working directory: never inside the repository.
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
dir="$(cd "${SB_THROWAWAY_DIR}" && pwd -P)"
assert_outside_repo "${dir}"
[[ "${dir}" != "/" && "${dir}" != "${HOME}" ]] || die "refusing to use ${dir}"
chmod 700 "${dir}"
mkdir -p "${dir}"/{config,cache,media}

nonce="$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"
printf '%s\ncontainer=%s\nnonce=%s\n' "${SB_MARKER_TAG}" "${SB_CONTAINER}" "${nonce}" >"${dir}/${SB_MARKER}"
mkdir -p "${SB_STATE_DIR}"
printf '%s\n%s\n' "${dir}" "${nonce}" >"${SB_POINTER}"
write_server_env "${dir}" "${bind}" "${port}" "${SB_IMAGE_TAG}" "${SB_IMAGE_ID_NEW}"
echo "image: ${SB_IMAGE_TAG} (${SB_IMAGE_ID_NEW})"

# Remove what we created if anything below fails (including a failed health wait).
created_container=0
created_network=0
cleanup() {
  local rc=$?
  if [[ "${rc}" -ne 0 ]]; then
    if [[ "${created_container}" == 1 ]] && container_labelled; then docker rm -f "${SB_CONTAINER}" >/dev/null 2>&1 || true; fi
    if [[ "${created_network}" == 1 ]] && network_labelled; then docker network rm "${SB_NETWORK}" >/dev/null 2>&1 || true; fi
    echo "up.sh failed; container and network removed. Working directory ${dir} remains; run down.sh to delete it." >&2
  fi
}
trap cleanup EXIT

docker network create --label sb-throwaway=1 "${SB_NETWORK}" >/dev/null
created_network=1
created_container=1
run_container "${dir}" "${bind}" "${port}" "${SB_IMAGE_ID_NEW}"

url="http://${bind}:${port}"
echo "waiting for ${url}/health ..."
if ! wait_healthy "${url}"; then
  docker logs --tail 30 "${SB_CONTAINER}" >&2 || true
  die "server did not become healthy within 180 s"
fi
verify_identity "${dir}" "${url}"
echo "up: ${SB_CONTAINER} at ${url}"
echo "SB_THROWAWAY_DIR=${dir}"
