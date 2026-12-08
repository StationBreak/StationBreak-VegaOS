#!/usr/bin/env bash
# Add the Shows and Movies libraries, scan, and create one non-admin user. Run after up.sh (which ran the
# wizard) and seed-media.sh. Writes the .configured sentinel, holding the run nonce, as its very last step.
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
# A bulk seeding that stopped part way (seed-bulk.sh) leaves this marker: the library is half populated.
[[ ! -e "${dir}/media/.bulk-seeding" ]] || die "bulk seeding stopped part way; the run is partially seeded: run down.sh and start over"
[[ -f "${dir}/credentials.env" ]] || die "no credentials.env: up.sh did not complete the wizard"
[[ ! -e "${dir}/${SB_SENTINEL}" ]] || die "already configured"
url="$(sb_url)"
container_owned "${SB_NONCE}" || die "container ${SB_CONTAINER} is missing or does not belong to this run"
verify_identity "${dir}" "${url}"

api_init "${dir}" "${url}"
trap 'rm -f "${SB_HDR}"' EXIT
admin_signin "${dir}"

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
# "Idle" is also the state before a scan has started, so the loop above can return early. Wait until the server counts as many
# films and episodes as there are clips on disk (seed-media.sh made them).
expected="$(find "${dir}/media" -name '*.mp4' ! -name '*.part.mp4' | wc -l)"
for _ in $(seq 1 300); do
  counted="$(api_nobody GET /Items/Counts | jq -r '(.MovieCount // 0) + (.EpisodeCount // 0)')"
  [[ "${counted}" -ge "${expected}" ]] && break
  sleep 2
done
[[ "${counted:-0}" -ge "${expected}" ]] || die "the library scan found ${counted:-0} of ${expected} clips in 10 minutes"

echo "creating non-admin user ..."
viewer_user="sb-viewer"
viewer_pw="$(openssl rand -hex 16)"
uid="$(U="${viewer_user}" P="${viewer_pw}" jq -n '{Name: env.U, Password: env.P}' | api POST /Users/New | jq -r .Id)"
[[ "${uid}" =~ ^[0-9a-f]{32}$ ]] || die "the server did not answer with a user id"
{
  echo "SB_USER=${viewer_user}"
  echo "SB_USER_PASSWORD=${viewer_pw}"
} >>"${dir}/credentials.env"
folders="$(api_nobody GET /Library/VirtualFolders | jq -c '[.[].ItemId]')"
api_nobody GET "/Users/${uid}" | jq --argjson f "${folders}" '.Policy
  | .IsAdministrator = false | .IsDisabled = false
  | .EnableMediaPlayback = true | .EnableAudioPlaybackTranscoding = true
  | .EnableVideoPlaybackTranscoding = true | .EnablePlaybackRemuxing = true
  | .EnableContentDownloading = false | .EnableRemoteControlOfOtherUsers = false
  | .EnableAllFolders = false | .EnabledFolders = $f' |
  api POST "/Users/${uid}/Policy" >/dev/null
# Subtitles always on, in English (#88): the server then names each clip's English sidecar as the default subtitle,
# which is the track the app shows.
api_nobody GET "/Users/${uid}" | jq '.Configuration
  | .SubtitleMode = "Always" | .SubtitleLanguagePreference = "eng"' |
  api POST "/Users/${uid}/Configuration" >/dev/null

printf '%s\n' "${SB_NONCE}" >"${dir}/${SB_SENTINEL}" # last step: expose.sh requires this
echo "configured: 2 libraries scanned, non-admin user created"
echo "credentials: ${dir}/credentials.env"
