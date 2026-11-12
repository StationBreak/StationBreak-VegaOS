#!/usr/bin/env bash
# Complete the first-run wizard, add the Shows and Movies libraries, scan, and create one non-admin user.
# Passwords are generated here and written only to ${SB_THROWAWAY_DIR}/credentials.env (mode 600).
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
[[ ! -e "${dir}/credentials.env" ]] || die "already configured (${dir}/credentials.env exists)"

url="$(sb_url)"
umask 077
client='MediaBrowser Client="sb-throwaway", Device="script", DeviceId="sb-throwaway-script", Version="1.0"'
hdr="${dir}/.auth-header" # curl reads headers from this file so the token never appears in argv
printf 'Authorization: %s\n' "${client}" >"${hdr}"
trap 'rm -f "${hdr}"' EXIT

# api METHOD PATH [json-body-from-stdin]; prints the response body.
api() {
  local method="$1" path="$2"
  if [[ -t 0 ]]; then
    curl -fsS --max-time 60 -X "${method}" -H "@${hdr}" "${url}${path}"
  else
    curl -fsS --max-time 60 -X "${method}" -H "@${hdr}" -H 'Content-Type: application/json' --data-binary @- "${url}${path}"
  fi
}
api_nobody() { curl -fsS --max-time 60 -X "$1" -H "@${hdr}" "${url}$2"; }

[[ "$(curl -fsS "${url}/health")" == "Healthy" ]] || die "server is not healthy at ${url}"
container_labelled || die "container ${SB_CONTAINER} is missing or lacks the sb-throwaway=1 label"
verify_identity "${dir}" "${url}" # the answering server must be this run's container, not something else on the port
[[ "$(api_nobody GET /System/Info/Public | jq -r .StartupWizardCompleted)" == "false" ]] ||
  die "first-run wizard already completed on this server"

admin_user="sb-admin"
viewer_user="sb-viewer"
admin_pw="$(openssl rand -hex 16)"
viewer_pw="$(openssl rand -hex 16)"
export admin_user admin_pw viewer_user viewer_pw

# Write credentials first (mode 600) so a partial run can still be cleaned up with down.sh.
{
  echo "SB_URL=${url}"
  echo "SB_ADMIN_USER=${admin_user}"
  echo "SB_ADMIN_PASSWORD=${admin_pw}"
  echo "SB_USER=${viewer_user}"
  echo "SB_USER_PASSWORD=${viewer_pw}"
} >"${dir}/credentials.env"
chmod 600 "${dir}/credentials.env"

echo "running first-run wizard ..."
echo '{"UICulture":"en-US","MetadataCountryCode":"US","PreferredMetadataLanguage":"en"}' | api POST /Startup/Configuration >/dev/null
api_nobody GET /Startup/User >/dev/null # the server creates its default user lazily
jq -n '{Name: env.admin_user, Password: env.admin_pw}' | api POST /Startup/User >/dev/null
echo '{"EnableRemoteAccess":true,"EnableAutomaticPortMapping":false}' | api POST /Startup/RemoteAccess >/dev/null
api_nobody POST /Startup/Complete >/dev/null

echo "signing in as admin ..."
token="$(jq -n '{Username: env.admin_user, Pw: env.admin_pw}' | api POST /Users/AuthenticateByName | jq -r .AccessToken)"
[[ -n "${token}" && "${token}" != "null" ]] || die "admin sign-in failed"
printf 'Authorization: %s, Token="%s"\n' "${client}" "${token}" >"${hdr}"

# Local .nfo only; no internet metadata providers, nothing written back into the media.
add_library() {
  local name="$1" type="$2" path="$3"
  jq -n --arg p "${path}" '{LibraryOptions: {
      EnableInternetProviders: false, EnableRealtimeMonitor: false, SaveLocalMetadata: false,
      MetadataSavers: [], LocalMetadataReaderOrder: ["Nfo"], AutomaticRefreshIntervalDays: 0,
      PathInfos: [{Path: $p}] }}' |
    api POST "/Library/VirtualFolders?name=${name}&collectionType=${type}&refreshLibrary=false" >/dev/null
}
echo "adding libraries ..."
add_library Shows tvshows /media/shows
add_library Movies movies /media/movies

echo "scanning ..."
api_nobody POST /Library/Refresh >/dev/null
sleep 3
for _ in $(seq 1 300); do
  state="$(api_nobody GET /ScheduledTasks | jq -r '.[] | select(.Key=="RefreshLibrary") | .State')"
  [[ "${state}" == "Idle" ]] && break
  sleep 2
done
[[ "${state:-}" == "Idle" ]] || die "library scan did not finish in 10 minutes"

echo "creating non-admin user ..."
uid="$(jq -n '{Name: env.viewer_user, Password: env.viewer_pw}' | api POST /Users/New | jq -r .Id)"
folders="$(api_nobody GET /Library/VirtualFolders | jq -c '[.[].ItemId]')"
api_nobody GET "/Users/${uid}" | jq --argjson f "${folders}" '.Policy
  | .IsAdministrator = false | .IsDisabled = false
  | .EnableMediaPlayback = true | .EnableAudioPlaybackTranscoding = true
  | .EnableVideoPlaybackTranscoding = true | .EnablePlaybackRemuxing = true
  | .EnableContentDownloading = false | .EnableRemoteControlOfOtherUsers = false
  | .EnableAllFolders = false | .EnabledFolders = $f' |
  api POST "/Users/${uid}/Policy" >/dev/null

echo "configured: wizard done, 2 libraries scanned, non-admin user created"
echo "credentials: ${dir}/credentials.env"
