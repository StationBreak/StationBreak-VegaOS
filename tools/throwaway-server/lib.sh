#!/usr/bin/env bash
# Shared settings and helpers for the throwaway-server scripts. Sourced, not run.
# Everything this tool creates is named sb-throwaway-* and labelled sb-throwaway=1 plus
# sb-throwaway.nonce=<run nonce>; nothing else is ever touched.
umask 077

SB_CONTAINER="sb-throwaway-jellyfin"
SB_NETWORK="sb-throwaway-net"
SB_MARKER=".sb-throwaway-marker"
SB_MARKER_TAG="sb-throwaway-v3"
SB_SENTINEL=".configured"
SB_DEFAULT_IMAGE="jellyfin/jellyfin:12.4.20261026-211555"
SB_STATE_DIR="${XDG_STATE_HOME:-${HOME}/.local/state}/sb-throwaway"
SB_POINTER="${SB_STATE_DIR}/current"
SB_RUNS_DIR="${SB_STATE_DIR}/runs"
SB_LIB_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SB_CLIENT='MediaBrowser Client="sb-throwaway", Device="script", DeviceId="sb-throwaway-script", Version="1.0"'

die() {
  echo "error: $*" >&2
  exit 1
}

need() {
  command -v "$1" >/dev/null 2>&1 || die "missing required command: $1"
}

valid_ipv4() {
  local ip="$1" o
  [[ "${ip}" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || return 1
  local IFS=.
  for o in ${ip}; do
    ((10#${o} <= 255)) || return 1
  done
}

valid_port() {
  [[ "$1" =~ ^[0-9]{1,5}$ ]] && ((10#$1 >= 1 && 10#$1 <= 65535))
}

# True when something accepts TCP connections on host:port (0.0.0.0 is probed as loopback).
port_in_use() {
  local host="$1" port="$2"
  [[ "${host}" == "0.0.0.0" ]] && host="127.0.0.1"
  timeout 3 bash -c "exec 3<>/dev/tcp/${host}/${port}" 2>/dev/null
}

# Path must not be inside the repository this tool lives in.
assert_outside_repo() {
  local p="$1" root
  if command -v git >/dev/null 2>&1; then
    root="$(git -C "${SB_LIB_DIR}" rev-parse --show-toplevel 2>/dev/null || true)"
  else
    root="$(cd "${SB_LIB_DIR}/../.." && pwd -P)" # no git: this script lives at <repo>/tools/throwaway-server
  fi
  if [[ -n "${root}" && ( "${p}" == "${root}" || "${p}" == "${root}"/* ) ]]; then
    die "${p} is inside the repository"
  fi
}

# Docker Engine older than 28 may expose loopback-published ports to the LAN.
check_docker_version() {
  local major
  major="$(docker version --format '{{.Server.Version}}' 2>/dev/null | cut -d. -f1)"
  if [[ ! "${major}" =~ ^[0-9]+$ ]] || ((major < 28)); then
    [[ "${SB_ALLOW_OLD_DOCKER:-0}" == "1" ]] ||
      die "Docker Engine ${major:-unknown} is older than 28: ports published on 127.0.0.1 may be reachable from other hosts on the LAN, which would expose the unconfigured server. Upgrade, or set SB_ALLOW_OLD_DOCKER=1 to accept that risk."
    echo "warning: old Docker Engine (${major:-unknown}); proceeding because SB_ALLOW_OLD_DOCKER=1" >&2
  fi
}

# ---- working directory, marker, pointer ----

# Marker: line 1 tag, line 2 container name, line 3 nonce=<32 hex>.
marker_nonce() { sed -n 's/^nonce=//p' "$1/${SB_MARKER}" | head -n 1; }

# Validate a directory as ours. Sets SB_REAL (resolved path) and SB_NONCE (the marker's nonce).
check_dir() {
  local d="$1" home_real
  [[ -d "${d}" && ! -L "${d}" ]] || die "${d} is not a plain directory"
  [[ -f "${d}/${SB_MARKER}" && "$(head -n 1 "${d}/${SB_MARKER}")" == "${SB_MARKER_TAG}" ]] ||
    die "${d} has no valid ${SB_MARKER} written by up.sh"
  [[ "$(sed -n '2p' "${d}/${SB_MARKER}")" == "container=${SB_CONTAINER}" ]] || die "${d}: marker names a different container"
  SB_NONCE="$(marker_nonce "${d}")"
  [[ "${SB_NONCE}" =~ ^[0-9a-f]{32}$ ]] || die "${d}: marker has no valid nonce"
  [[ "$(stat -c %u "${d}")" == "$(id -u)" ]] || die "${d} is not owned by the current user"
  SB_REAL="$(cd "${d}" && pwd -P)"
  home_real="$(cd "${HOME}" && pwd -P)"
  [[ "${SB_REAL}" != "/" && "${SB_REAL}" != "${home_real}" ]] || die "refusing to use ${SB_REAL}"
  assert_outside_repo "${SB_REAL}"
  # Anyone can write a marker; only up.sh records the run (state dir is mode 700) with the path it created.
  [[ -f "${SB_RUNS_DIR}/${SB_NONCE}" && "$(<"${SB_RUNS_DIR}/${SB_NONCE}")" == "${SB_REAL}" ]] ||
    die "${SB_REAL} has no run record in ${SB_RUNS_DIR} naming it; not treating it as this tool's directory"
}

# State directory (mode 700) and run record for a new run.
record_run() { # dir nonce
  mkdir -p -m 700 "${SB_STATE_DIR}" "${SB_RUNS_DIR}"
  chmod 700 "${SB_STATE_DIR}" "${SB_RUNS_DIR}"
  printf '%s' "$1" >"${SB_RUNS_DIR}/$2"
}

# Resolve the working directory: SB_THROWAWAY_DIR, else the pointer file (path + nonce).
# Sets SB_THROWAWAY_DIR (resolved), SB_NONCE, and SB_POINTER_MATCHES (1 when the pointer names this directory).
resolve_dir() {
  local from_pointer=0 ptr_path="" ptr_nonce=""
  if [[ -r "${SB_POINTER}" ]]; then
    ptr_path="$(sed -n '1p' "${SB_POINTER}")"
    ptr_nonce="$(sed -n '2p' "${SB_POINTER}")"
  fi
  if [[ -z "${SB_THROWAWAY_DIR:-}" ]]; then
    [[ -n "${ptr_path}" ]] || die "no working directory: run up.sh first or set SB_THROWAWAY_DIR"
    SB_THROWAWAY_DIR="${ptr_path}"
    from_pointer=1
  fi
  [[ "${SB_THROWAWAY_DIR}" == /* ]] || die "SB_THROWAWAY_DIR must be an absolute path"
  check_dir "${SB_THROWAWAY_DIR}"
  SB_POINTER_MATCHES=0
  if [[ "${from_pointer}" == 1 || "${SB_REAL}" == "${ptr_path}" ]]; then
    [[ "${ptr_nonce}" == "${SB_NONCE}" ]] || die "nonce in ${SB_POINTER} does not match the marker in ${SB_REAL}"
    SB_POINTER_MATCHES=1
  fi
  SB_THROWAWAY_DIR="${SB_REAL}"
  export SB_THROWAWAY_DIR
}

# ---- server.env (written by up.sh, the only source of bind/port/image for later scripts) ----

write_server_env() { # dir bind port image_tag image_id
  {
    echo "SB_BIND=$2"
    echo "SB_PORT=$3"
    echo "SB_CONTAINER=${SB_CONTAINER}"
    echo "SB_IMAGE=$4"
    echo "SB_IMAGE_ID=$5"
    echo "SB_SILENT=${SB_SILENT_REC:-0}"
  } >"$1/server.env.tmp"
  mv "$1/server.env.tmp" "$1/server.env"
}

# Read server.env without sourcing it; whitelist keys and validate values.
load_server_env() {
  local dir="$1" k v
  [[ -f "${dir}/server.env" ]] || die "${dir}/server.env is missing; run up.sh"
  SB_BIND="" SB_PORT="" SB_IMAGE="" SB_IMAGE_ID="" SB_ENV_CONTAINER="" SB_SILENT_REC=0
  while IFS='=' read -r k v; do
    case "${k}" in
      SB_BIND) SB_BIND="${v}" ;;
      SB_PORT) SB_PORT="${v}" ;;
      SB_CONTAINER) SB_ENV_CONTAINER="${v}" ;;
      SB_IMAGE) SB_IMAGE="${v}" ;;
      SB_IMAGE_ID) SB_IMAGE_ID="${v}" ;;
      SB_SILENT) SB_SILENT_REC="${v}" ;;
    esac
  done <"${dir}/server.env"
  valid_ipv4 "${SB_BIND}" || die "server.env: bad SB_BIND"
  valid_port "${SB_PORT}" || die "server.env: bad SB_PORT"
  [[ "${SB_SILENT_REC}" == 0 || "${SB_SILENT_REC}" == 1 ]] || die "server.env: bad SB_SILENT"
  [[ "${SB_ENV_CONTAINER}" == "${SB_CONTAINER}" ]] || die "server.env: unexpected container name"
  [[ "${SB_IMAGE_ID}" =~ ^sha256:[0-9a-f]{64}$ ]] || die "server.env: bad SB_IMAGE_ID"
}

# URL the host-side scripts use (from server.env).
sb_url() {
  local host="${SB_BIND}"
  [[ "${host}" == "0.0.0.0" ]] && host="127.0.0.1"
  echo "http://${host}:${SB_PORT}"
}

# Read the admin account from credentials.env (whitelisted keys, never sourced) into
# SB_ADMIN_USER_V / SB_ADMIN_PW_V (not exported).
load_admin_credentials() {
  local file="$1/credentials.env" k v
  [[ -f "${file}" ]] || die "${file} is missing"
  SB_ADMIN_USER_V="" SB_ADMIN_PW_V=""
  while IFS='=' read -r k v; do
    case "${k}" in
      SB_ADMIN_USER) SB_ADMIN_USER_V="${v}" ;;
      SB_ADMIN_PASSWORD) SB_ADMIN_PW_V="${v}" ;;
    esac
  done <"${file}"
  [[ -n "${SB_ADMIN_USER_V}" && -n "${SB_ADMIN_PW_V}" ]] || die "${file}: admin credentials missing"
}

# ---- docker helpers (only ever our own, nonce-labelled objects) ----

container_owned() { # nonce
  [[ "$(docker container inspect --format '{{index .Config.Labels "sb-throwaway"}}|{{index .Config.Labels "sb-throwaway.nonce"}}' "${SB_CONTAINER}" 2>/dev/null)" == "1|$1" ]]
}
network_owned() { # nonce
  [[ "$(docker network inspect --format '{{index .Labels "sb-throwaway"}}|{{index .Labels "sb-throwaway.nonce"}}' "${SB_NETWORK}" 2>/dev/null)" == "1|$1" ]]
}

# Resolve SB_IMAGE_TAG / SB_IMAGE_ID_NEW from SB_JELLYFIN_IMAGE. Never pulls unless SB_PULL=1.
resolve_image() {
  local image="${SB_JELLYFIN_IMAGE:-${SB_DEFAULT_IMAGE}}"
  if [[ "${SB_JELLYFIN_IMAGE_FORCE:-0}" != "1" ]]; then
    [[ "${image}" =~ ^jellyfin/jellyfin:12(\.[0-9A-Za-z_-]+)*$ ]] ||
      die "image ${image} is not jellyfin/jellyfin:12.x (set SB_JELLYFIN_IMAGE_FORCE=1 to override)"
  fi
  if ! docker image inspect "${image}" >/dev/null 2>&1; then
    if [[ "${SB_PULL:-0}" == "1" ]]; then
      echo "pulling ${image} (SB_PULL=1) ..."
      docker pull "${image}" >/dev/null
    else
      die "image ${image} is not present locally; set SB_PULL=1 to pull exactly that tag"
    fi
  fi
  SB_IMAGE_TAG="${image}"
  SB_IMAGE_ID_NEW="$(docker image inspect --format '{{.Id}}' "${image}")"
}

# Start the container published on bind:port. Software transcoding only; no --gpus, no devices.
# Watchtower is told to leave it alone.
run_container() { # dir bind port image_id nonce
  local dir="$1" bind="$2" port="$3" image_id="$4" nonce="$5"
  docker run -d \
    --pull=never \
    --name "${SB_CONTAINER}" \
    --network "${SB_NETWORK}" \
    --label "com.centurylinklabs.watchtower.enable=false" \
    --label "sb-throwaway=1" \
    --label "sb-throwaway.nonce=${nonce}" \
    --user "$(id -u):$(id -g)" \
    --cap-drop ALL \
    --security-opt no-new-privileges:true \
    --pids-limit 512 \
    --restart no \
    --memory 3g \
    --cpus 4 \
    -p "${bind}:${port}:8096" \
    -v "${dir}/config:/config" \
    -v "${dir}/cache:/cache" \
    -v "${dir}/media:/media:ro" \
    "${image_id}" >/dev/null
}

wait_healthy() { # url
  local _
  for _ in $(seq 1 90); do
    [[ "$(curl -fsS --max-time 3 "$1/health" 2>/dev/null || true)" == "Healthy" ]] && return 0
    sleep 2
  done
  return 1
}

# The server answering at $2 must be the one whose id is stored in our config directory ($1).
verify_identity() { # dir url
  local file="$1/config/data/device.txt" local_id public_id
  [[ -r "${file}" ]] || die "cannot verify server identity: ${file} not found"
  local_id="$(tr -d '\357\273\277\r\n ' <"${file}")"
  public_id="$(curl -fsS --max-time 5 "$2/System/Info/Public" | jq -r '.Id // empty')"
  [[ -n "${local_id}" && "${local_id}" == "${public_id}" ]] ||
    die "the server answering at $2 is not the one using ${1}/config; refusing to continue"
}

# ---- API helpers: headers live in a mode-600 file so no token or password is ever in argv ----

# api_init dir url: unauthenticated client header. Callers should `trap 'rm -f "${SB_HDR}"' EXIT`.
api_init() {
  SB_HDR="$(mktemp -p "$1" .auth-header.XXXXXX)"
  SB_API_URL="$2"
  printf 'Authorization: %s\n' "${SB_CLIENT}" >"${SB_HDR}"
}
api_nobody() { curl -fsS --max-time 60 -X "$1" -H "@${SB_HDR}" "${SB_API_URL}$2"; }
api() { curl -fsS --max-time 60 -X "$1" -H "@${SB_HDR}" -H 'Content-Type: application/json' --data-binary @- "${SB_API_URL}$2"; }

# Sign in as the admin from credentials.env (body on stdin) and switch the header file to the token.
# Sets SB_ADMIN_ID.
admin_signin() { # dir
  local resp token
  load_admin_credentials "$1"
  resp="$(U="${SB_ADMIN_USER_V}" P="${SB_ADMIN_PW_V}" jq -n '{Username: env.U, Pw: env.P}' | api POST /Users/AuthenticateByName)" ||
    die "admin sign-in failed"
  token="$(jq -r '.AccessToken // empty' <<<"${resp}")"
  SB_ADMIN_ID="$(jq -r '.User.Id // empty' <<<"${resp}")"
  [[ -n "${token}" && -n "${SB_ADMIN_ID}" ]] || die "admin sign-in failed"
  printf 'Authorization: %s, Token="%s"\n' "${SB_CLIENT}" "${token}" >"${SB_HDR}"
}
