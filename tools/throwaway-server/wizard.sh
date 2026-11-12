#!/usr/bin/env bash
# Complete the first-run wizard and write the admin credentials. Called by up.sh right after the server is
# healthy, so the unauthenticated wizard is open for seconds, not minutes. Can also be run by hand.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${here}/lib.sh"

need curl
need jq
need openssl
need docker
resolve_dir
dir="${SB_THROWAWAY_DIR}"
load_server_env "${dir}"
[[ ! -e "${dir}/credentials.env" ]] || die "wizard already run (${dir}/credentials.env exists)"
url="$(sb_url)"
container_owned "${SB_NONCE}" || die "container ${SB_CONTAINER} is missing or does not belong to this run"
[[ "$(curl -fsS "${url}/health")" == "Healthy" ]] || die "server is not healthy at ${url}"
verify_identity "${dir}" "${url}"

api_init "${dir}" "${url}"
trap 'rm -f "${SB_HDR}"' EXIT
[[ "$(api_nobody GET /System/Info/Public | jq -r .StartupWizardCompleted)" == "false" ]] ||
  die "first-run wizard already completed on this server"

admin_user="sb-admin"
admin_pw="$(openssl rand -hex 16)"
export admin_user admin_pw

# Credentials first (mode 600) so a partial run can still be cleaned up with down.sh.
{
  echo "SB_URL=${url}"
  echo "SB_ADMIN_USER=${admin_user}"
  echo "SB_ADMIN_PASSWORD=${admin_pw}"
} >"${dir}/credentials.env"
chmod 600 "${dir}/credentials.env"

echo "running first-run wizard ..."
echo '{"UICulture":"en-US","MetadataCountryCode":"US","PreferredMetadataLanguage":"en"}' | api POST /Startup/Configuration >/dev/null
api_nobody GET /Startup/User >/dev/null # the server creates its default user lazily
jq -n '{Name: env.admin_user, Password: env.admin_pw}' | api POST /Startup/User >/dev/null
echo '{"EnableRemoteAccess":true,"EnableAutomaticPortMapping":false}' | api POST /Startup/RemoteAccess >/dev/null
api_nobody POST /Startup/Complete >/dev/null
admin_signin "${dir}" # proves the credentials we wrote are the ones the server accepts
echo "wizard complete; admin credentials in ${dir}/credentials.env"
