#!/usr/bin/env bash
# Shared settings and helpers for the throwaway-server scripts. Sourced, not run.
# Everything this tool creates is named sb-throwaway-*; nothing else is ever touched.

SB_CONTAINER="sb-throwaway-jellyfin"
SB_NETWORK="sb-throwaway-net"
SB_MARKER=".sb-throwaway-marker"
SB_MARKER_TAG="sb-throwaway-v1"
SB_IMAGE="${SB_JELLYFIN_IMAGE:-jellyfin/jellyfin:12.4.20261026-211555}"
SB_BIND="${SB_BIND:-127.0.0.1}"
SB_PORT="${SB_PORT:-18096}"
SB_STATE_DIR="${XDG_STATE_HOME:-${HOME}/.local/state}/sb-throwaway"
SB_POINTER="${SB_STATE_DIR}/current"

die() {
  echo "error: $*" >&2
  exit 1
}

need() {
  command -v "$1" >/dev/null 2>&1 || die "missing required command: $1"
}

# Resolve the working directory: SB_THROWAWAY_DIR, else the pointer file up.sh wrote.
resolve_dir() {
  if [[ -n "${SB_THROWAWAY_DIR:-}" ]]; then
    :
  elif [[ -r "${SB_POINTER}" ]]; then
    SB_THROWAWAY_DIR="$(<"${SB_POINTER}")"
  else
    die "no working directory: run up.sh first or set SB_THROWAWAY_DIR"
  fi
  [[ "${SB_THROWAWAY_DIR}" == /* ]] || die "SB_THROWAWAY_DIR must be an absolute path"
  export SB_THROWAWAY_DIR
}

# True when the directory carries the marker written by up.sh.
has_marker() {
  [[ -d "$1" && ! -L "$1" && -f "$1/${SB_MARKER}" ]] &&
    [[ "$(head -n 1 "$1/${SB_MARKER}")" == "${SB_MARKER_TAG}" ]]
}

# URL the host-side scripts use to reach the server.
sb_url() {
  local host="${SB_BIND}"
  [[ "${host}" == "0.0.0.0" ]] && host="127.0.0.1"
  echo "http://${host}:${SB_PORT}"
}
