#!/usr/bin/env bash
# Start a throwaway Jellyfin 12 container with empty config/cache/media directories, then run the first-run
# wizard at once. Always published on 127.0.0.1; use expose.sh after configure.sh to publish on a LAN address.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${here}/lib.sh" # also sets umask 077

need docker
need curl
need jq

bind="${SB_BIND:-127.0.0.1}"
port="${SB_PORT:-18096}"
valid_ipv4 "${bind}" || die "SB_BIND must be a dotted IPv4 address"
[[ "${bind}" == "127.0.0.1" ]] ||
  die "up.sh only publishes on 127.0.0.1 (an unconfigured server must not be reachable from the network); run expose.sh <ip> after configure.sh"
valid_port "${port}" || die "SB_PORT must be a number from 1 to 65535"

check_docker_version
resolve_image
docker container inspect "${SB_CONTAINER}" >/dev/null 2>&1 && die "container ${SB_CONTAINER} already exists; run down.sh first"
docker network inspect "${SB_NETWORK}" >/dev/null 2>&1 && die "network ${SB_NETWORK} already exists; run down.sh first"
port_in_use "${bind}" "${port}" && die "something already listens on ${bind}:${port}; set SB_PORT to a free port"

# Working directory: resolve where it will be and check it is outside the repository before creating anything.
if [[ -n "${SB_THROWAWAY_DIR:-}" ]]; then
  [[ "${SB_THROWAWAY_DIR}" == /* ]] || die "SB_THROWAWAY_DIR must be an absolute path"
  if [[ -e "${SB_THROWAWAY_DIR}" ]]; then
    [[ -d "${SB_THROWAWAY_DIR}" && ! -L "${SB_THROWAWAY_DIR}" ]] || die "${SB_THROWAWAY_DIR} is not a plain directory"
    [[ -z "$(ls -A "${SB_THROWAWAY_DIR}")" ]] || die "${SB_THROWAWAY_DIR} exists and is not empty"
    want="$(cd "${SB_THROWAWAY_DIR}" && pwd -P)"
  else
    parent="$(dirname "${SB_THROWAWAY_DIR}")"
    [[ -d "${parent}" ]] || die "parent directory ${parent} does not exist"
    want="$(cd "${parent}" && pwd -P)/$(basename "${SB_THROWAWAY_DIR}")"
  fi
else
  tmp_base="${TMPDIR:-/tmp}"
  [[ -d "${tmp_base}" ]] || die "temp directory ${tmp_base} does not exist"
  want="$(cd "${tmp_base}" && pwd -P)/sb-throwaway"
fi
assert_outside_repo "${want}"
home_real="$(cd "${HOME}" && pwd -P)"
[[ "${want}" != "/" && "${want}" != "${home_real}" ]] || die "refusing to use ${want}"
if [[ -n "${SB_THROWAWAY_DIR:-}" ]]; then
  mkdir -p "${want}"
  dir="${want}"
else
  dir="$(mktemp -d -p "$(dirname "${want}")" sb-throwaway.XXXXXXXX)"
fi
chmod 700 "${dir}"
mkdir -p "${dir}"/{config,cache,media}

nonce="$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"
printf '%s\ncontainer=%s\nnonce=%s\n' "${SB_MARKER_TAG}" "${SB_CONTAINER}" "${nonce}" >"${dir}/${SB_MARKER}"
mkdir -p "${SB_STATE_DIR}"
printf '%s\n%s\n' "${dir}" "${nonce}" >"${SB_POINTER}"
write_server_env "${dir}" "${bind}" "${port}" "${SB_IMAGE_TAG}" "${SB_IMAGE_ID_NEW}"
echo "image: ${SB_IMAGE_TAG} (${SB_IMAGE_ID_NEW})"

# Remove what we created if anything below fails (including a failed health wait or wizard).
created_container=0
created_network=0
cleanup() {
  local rc=$?
  if [[ "${rc}" -ne 0 ]]; then
    if [[ "${created_container}" == 1 ]] && container_owned "${nonce}"; then docker rm -f "${SB_CONTAINER}" >/dev/null 2>&1 || true; fi
    if [[ "${created_network}" == 1 ]] && network_owned "${nonce}"; then docker network rm "${SB_NETWORK}" >/dev/null 2>&1 || true; fi
    echo "up.sh failed; container and network removed. Working directory ${dir} remains; run down.sh to delete it." >&2
  fi
}
trap cleanup EXIT

docker network create --label sb-throwaway=1 --label "sb-throwaway.nonce=${nonce}" "${SB_NETWORK}" >/dev/null
created_network=1
created_container=1
run_container "${dir}" "${bind}" "${port}" "${SB_IMAGE_ID_NEW}" "${nonce}"

url="http://${bind}:${port}"
echo "waiting for ${url}/health ..."
if ! wait_healthy "${url}"; then
  docker logs --tail 30 "${SB_CONTAINER}" >&2 || true
  die "server did not become healthy within 180 s"
fi
verify_identity "${dir}" "${url}"
"${here}/wizard.sh"
echo "up: ${SB_CONTAINER} at ${url}"
echo "SB_THROWAWAY_DIR=${dir}"
