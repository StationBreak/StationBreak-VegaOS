#!/usr/bin/env bash
# Usage: expose.sh <ipv4>
# Recreate the container (same /config, /cache, /media) published on a LAN address.
# Only a server this run configured is exposed: .configured must hold the run nonce, the admin from
# credentials.env must sign in, and it must be the only administrator.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${here}/lib.sh"

need docker
need curl
need jq
[[ $# -eq 1 ]] || die "usage: expose.sh <ipv4 address>"
new_bind="$1"
valid_ipv4 "${new_bind}" || die "'${new_bind}' is not a dotted IPv4 address"
if [[ "${new_bind}" == "0.0.0.0" && "${SB_ALLOW_ANY_ADDRESS:-0}" != "1" ]]; then
  die "0.0.0.0 publishes on every interface; give a specific address or set SB_ALLOW_ANY_ADDRESS=1"
fi

resolve_dir
dir="${SB_THROWAWAY_DIR}"
load_server_env "${dir}"
[[ -f "${dir}/${SB_SENTINEL}" && "$(<"${dir}/${SB_SENTINEL}")" == "${SB_NONCE}" ]] ||
  die "${SB_SENTINEL} is missing or has the wrong nonce: run configure.sh to completion first"
container_owned "${SB_NONCE}" || die "container ${SB_CONTAINER} is missing or does not belong to this run"
network_owned "${SB_NONCE}" || die "network ${SB_NETWORK} is missing or does not belong to this run"

old_bind="${SB_BIND}"
url="$(sb_url)"
verify_identity "${dir}" "${url}"
api_init "${dir}" "${url}"
trap 'rm -f "${SB_HDR}"' EXIT
[[ "$(api_nobody GET /System/Info/Public | jq -r .StartupWizardCompleted)" == "true" ]] ||
  die "first-run wizard is not complete"
admin_signin "${dir}"
admins="$(api_nobody GET /Users | jq -c '[.[] | select(.Policy.IsAdministrator == true) | .Id]')"
[[ "${admins}" == "[\"${SB_ADMIN_ID}\"]" ]] ||
  die "the account from credentials.env must be the server's only administrator; refusing to publish"
# Nothing may have been added behind the wizard's back: no API keys, exactly the two accounts we created.
[[ "$(api_nobody GET /Auth/Keys | jq '.Items | length')" == "0" ]] ||
  die "the server has API keys we did not create; refusing to publish"
[[ "$(api_nobody GET /Users | jq -c '[.[].Name] | sort')" == '["sb-admin","sb-viewer"]' ]] ||
  die "the server must hold exactly the accounts sb-admin and sb-viewer; refusing to publish"
[[ "${new_bind}" != "${old_bind}" ]] || die "already published on ${old_bind}"
port_in_use "${new_bind}" "${SB_PORT}" && die "something already listens on ${new_bind}:${SB_PORT}"

if [[ "${new_bind}" != 127.* ]]; then
  echo "warning: publishing on ${new_bind}:${SB_PORT}, reachable from the network. Docker-published ports bypass ufw/firewalld. Run down.sh when finished." >&2
fi

docker rm -f "${SB_CONTAINER}" >/dev/null
if ! run_container "${dir}" "${new_bind}" "${SB_PORT}" "${SB_IMAGE_ID}" "${SB_NONCE}"; then
  docker rm -f "${SB_CONTAINER}" >/dev/null 2>&1 || true
  echo "could not publish on ${new_bind}; restoring ${old_bind}" >&2
  run_container "${dir}" "${old_bind}" "${SB_PORT}" "${SB_IMAGE_ID}" "${SB_NONCE}" || true
  die "expose failed"
fi
write_server_env "${dir}" "${new_bind}" "${SB_PORT}" "${SB_IMAGE}" "${SB_IMAGE_ID}"
load_server_env "${dir}"
url="$(sb_url)"
if ! wait_healthy "${url}"; then
  docker logs --tail 30 "${SB_CONTAINER}" >&2 || true
  die "server did not become healthy on ${new_bind} within 180 s"
fi
verify_identity "${dir}" "${url}"
sed -i "s|^SB_URL=.*|SB_URL=${url}|" "${dir}/credentials.env"
echo "exposed: ${url}"
echo "sign in as SB_USER with the password in ${dir}/credentials.env"
