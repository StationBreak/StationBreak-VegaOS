#!/usr/bin/env bash
# Generate a LARGE synthetic library of metadata-only items: SB_BULK_ITEMS films and episodes (default 10000, at most 20000), for the scale checks
# (#100: first full sync time and memory, the lineup build and the guide with thousands of items; #185: cold launches on a big library).
# Synthetic data only. Deterministic: names, ratings, genres, years, studios and clips derive only from the index and SB_SEED.
#
# "Metadata-only": every item is a .nfo (the library reads local .nfo files only) plus a media file that is a HARD LINK to one of three small base
# clips (about 22, 44 and 95 minutes, encoded once at 160x90 and looped without re-encoding), so ten thousand items take about as much disk as three
# clips. The server probes each file for its real length, so the runtimes are the base clips' and the planner sees realistic lengths; nothing here is
# meant to be played at its labelled content (every item shows the same test picture). Run after up.sh and before configure.sh, instead of or
# together with seed-media.sh.
#
# Everything is written under ${SB_THROWAWAY_DIR}/media, which down.sh already accepts: the base clips in media/.bulk-bases (named *.base, so
# configure.sh's count of *.mp4 files is the item count), and the markers media/.bulk-seeding (while it runs) and media/.bulk-seeded (when done).
# The libraries are media/shows and media/movies only, so the server never sees the bases or the markers.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${here}/lib.sh"

need ffmpeg
need ln
resolve_dir

# 20000 is the most this script accepts; 10000 is the size #100 names. Neither has been run against a real server: the first scan of that many
# items must finish inside configure.sh's 10-minute wait (the server container has 3 GB of memory and 4 CPUs).
SB_BULK_MAX=20000
SB_BULK_ITEMS="${SB_BULK_ITEMS:-10000}"
[[ "${SB_BULK_ITEMS}" =~ ^[1-9][0-9]{0,4}$ && "${SB_BULK_ITEMS}" -le "${SB_BULK_MAX}" ]] ||
  die "SB_BULK_ITEMS must be a whole number from 1 to ${SB_BULK_MAX}"
SB_SEED="${SB_SEED:-1}"
[[ "${SB_SEED}" =~ ^[0-9]{1,9}$ ]] || die "SB_SEED must be a whole number"
SB_SILENT="${SB_SILENT:-0}"
[[ "${SB_SILENT}" == 0 || "${SB_SILENT}" == 1 ]] || die "SB_SILENT must be 0 or 1"
load_server_env "${SB_THROWAWAY_DIR}"
media="${SB_THROWAWAY_DIR}/media"
if [[ -n "$(find "${media}" -name '*.mp4' -print -quit 2>/dev/null)" && "${SB_SILENT_REC}" != "${SB_SILENT}" ]]; then
  die "media in this run was seeded with SB_SILENT=${SB_SILENT_REC}; run down.sh and start over to change it"
fi
[[ ! -e "${media}/.bulk-seeded" ]] || die "already seeded in bulk; run down.sh and start over"
[[ ! -e "${media}/.bulk-seeding" ]] || die "partial bulk seeding found; run down.sh and start over"

# Free space and inodes, before anything is written. About 3 inodes per item (a film is a directory, an .nfo and a link; an episode an .nfo and a
# link) and, in blocks, about 12 KB per item plus the base clips; 20000 items are about 60000 inodes and 250 MB. On a RAM-backed file system (tmpfs)
# that is memory: a warning, not a refusal.
mkdir -p "${media}"
need_inodes=$((SB_BULK_ITEMS * 3 + 2000))
need_bytes=$((100 * 1024 * 1024 + SB_BULK_ITEMS * 12 * 1024))
# A df that cannot answer (no --output, as on BusyBox) leaves a value empty: the checks then say so and are skipped, never kill the script.
free_bytes="$(df --output=avail -B1 "${media}" 2>/dev/null | tail -n 1 | tr -d ' ')" || true
free_inodes="$(df --output=iavail "${media}" 2>/dev/null | tail -n 1 | tr -d ' ')" || true
total_inodes="$(df --output=itotal "${media}" 2>/dev/null | tail -n 1 | tr -d ' ')" || true
fstype="$(df --output=fstype "${media}" 2>/dev/null | tail -n 1 | tr -d ' ')" || true
if [[ "${free_bytes}" =~ ^[0-9]+$ ]]; then
  if [[ "${free_bytes}" -lt "${need_bytes}" ]]; then
    die "not enough free space in ${SB_THROWAWAY_DIR}: about $((need_bytes / 1048576)) MB needed, $((free_bytes / 1048576)) MB free"
  fi
else
  echo "note: cannot read the free space of ${SB_THROWAWAY_DIR}; not checked" >&2
fi
# Some file systems (btrfs) report 0 inodes in total and 0 free: that is "unknown", not "none left".
if [[ "${total_inodes}" =~ ^[0-9]+$ && "${total_inodes}" -gt 0 && "${free_inodes}" =~ ^[0-9]+$ ]]; then
  if [[ "${free_inodes}" -lt "${need_inodes}" ]]; then
    die "not enough free inodes in ${SB_THROWAWAY_DIR}: about ${need_inodes} needed, ${free_inodes} free"
  fi
else
  echo "note: the inodes of ${SB_THROWAWAY_DIR} are not reported; not checked" >&2
fi
if [[ "${fstype}" == tmpfs || "${fstype}" == ramfs ]]; then
  echo "warning: ${SB_THROWAWAY_DIR} is on ${fstype} (RAM): about $((need_bytes / 1048576)) MB of memory; set SB_THROWAWAY_DIR for disk" >&2
fi

SB_SILENT_REC="${SB_SILENT}"
write_server_env "${SB_THROWAWAY_DIR}" "${SB_BIND}" "${SB_PORT}" "${SB_IMAGE}" "${SB_IMAGE_ID}"

shows="${media}/shows"
movies="${media}/movies"
bases="${media}/.bulk-bases"
mkdir -p "${shows}" "${movies}" "${bases}"
complete=0
on_exit() {
  local status=$?
  if [[ "${status}" != 0 && "${complete}" != 1 && -e "${media}/.bulk-seeding" ]]; then
    echo "error: bulk seeding stopped part way; the run is partially seeded: run down.sh and start over" >&2
  fi
}
# The trap is in place before the marker goes down, and the marker goes down BEFORE anything is generated: a run that stops half way (ffmpeg, a full
# disk, Ctrl-C) leaves it, and the next run says so. (The trap says nothing unless the marker is there, so a refusal before it stays a plain error.)
trap on_exit EXIT
trap 'exit 130' INT TERM
: >"${media}/.bulk-seeding"

# A base clip: out minutes. 160x90, 2 fps, H.264 (video only with SB_SILENT=1, else a quiet AAC track), encoded 30 s, then looped to length.
make_base() {
  local out="$1" minutes="$2" audio_in=() audio_out=(-an)
  [[ -f "${out}" ]] && return 0
  if [[ "${SB_SILENT}" == 0 ]]; then
    audio_in=(-f lavfi -i "sine=frequency=330:sample_rate=48000:duration=30")
    audio_out=(-c:a aac -b:a 16k -ac 1 -shortest)
  fi
  ffmpeg -hide_banner -loglevel error -nostdin -y \
    -f lavfi -i "testsrc2=size=160x90:rate=2:duration=30" "${audio_in[@]}" \
    -c:v libx264 -preset veryfast -profile:v main -pix_fmt yuv420p -g 4 -keyint_min 4 -sc_threshold 0 -b:v 20k \
    "${audio_out[@]}" -map_metadata -1 -fflags +bitexact -movflags +faststart -f mp4 "${out}.part"
  ffmpeg -hide_banner -loglevel error -nostdin -y -stream_loop -1 -i "${out}.part" -t "$((minutes * 60))" \
    -c copy -map_metadata -1 -movflags +faststart -f mp4 "${out}.long"
  mv "${out}.long" "${out}" && rm -f "${out}.part"
}
echo "encoding 3 base clips ..."
make_base "${bases}/short.base" 22
make_base "${bases}/medium.base" 44
make_base "${bases}/long.base" 95

# Hard links need the base clips and the items on one file system (they are both under media/). One link now, before any item, so a file system
# that cannot make them says so here and not at the first item.
probe="${media}/.bulk-link-probe"
ln "${bases}/short.base" "${probe}" 2>/dev/null || die "hard links failed: the run directory must be on one file system that supports them"
rm -f "${probe}"

nfo_head='<?xml version="1.0" encoding="utf-8" standalone="yes"?>'
# Every item says it was added on 2020-01-01 (<dateadded>), as seed-media.sh does: StationBreak schedules a day only from items added before
# that day began.

genres_xml() {
  local IFS=',' g
  for g in $1; do printf '  <genre>%s</genre>\n' "${g}"; done
}

# rating|genres profiles, used by index mod their count.
film_profiles=(
  "G|Family,Animation,Kids" "PG|Family,Comedy" "PG-13|Comedy" "PG-13|Action,Adventure" "R|Drama" "R|Thriller"
  "PG-13|Science Fiction" "PG-13|Comedy,Romance" "TV-14|Drama,Romance" "G|Fantasy,Family,Kids" "PG|Animation,Adventure,Comedy" "TV-MA|Drama,Crime"
)
show_profiles=(
  "TV-Y|Animation,Kids,Family" "TV-Y7|Animation,Adventure,Kids" "TV-G|Family,Comedy" "TV-PG|Comedy" "TV-PG|Documentary,Family" "TV-14|Drama,Mystery"
  "TV-14|Science Fiction,Action" "TV-14|Crime,Mystery" "TV-PG|Reality" "TV-G|Documentary" "TV-PG|Comedy,Talk" "TV-MA|Drama,Crime,Thriller"
)
tags=(sitcom prestige detective cartoon "reality tv" history space "talk show" thriller family drama comedy)

films=$((SB_BULK_ITEMS * 4 / 10))
episodes=$((SB_BULK_ITEMS - films))
# 4 seasons of 10 episodes per series.
per_series=40
series_count=$(((episodes + per_series - 1) / per_series))

# link_clip DEST INDEX: DEST is a hard link to one of the three base clips, chosen from the item's running index and SB_SEED (integer arithmetic,
# no process per item). A plain `ln`: a file that is already there is an error (a partial run), never silently replaced.
link_clip() {
  local pick x
  x=$(((($2 + 1) * 1103515245 + 10#${SB_SEED} * 12345 + 12345) & 0x7fffffff))
  case $(((x >> 8) % 3)) in
    0) pick=short ;;
    1) pick=medium ;;
    *) pick=long ;;
  esac
  ln "${bases}/${pick}.base" "$1" || die "could not link ${1##*/}: a file is already there or the file system refused (partial run: run down.sh and start over)"
}

echo "writing ${films} films ..."
index=0
for ((i = 1; i <= films; i++)); do
  n="$(printf '%05d' "${i}")"
  IFS='|' read -r rating genres <<<"${film_profiles[$((i % ${#film_profiles[@]}))]}"
  studio="Synthetic Studio $((1 + i % 7))"
  year=$((1975 + (i * 7) % 50))
  name="Bulk Film ${n}"
  mdir="${movies}/${name} (${year})"
  mkdir "${mdir}"
  base="${mdir}/${name} (${year})"
  {
    printf '%s\n<movie>\n' "${nfo_head}"
    printf '  <dateadded>2020-01-01 00:00:00</dateadded>\n  <title>%s</title>\n' "${name}"
    printf '  <plot>Synthetic bulk film. No real content.</plot>\n  <mpaa>%s</mpaa>\n  <year>%s</year>\n' "${rating}" "${year}"
    printf '  <premiered>%s-06-01</premiered>\n  <studio>%s</studio>\n' "${year}" "${studio}"
    genres_xml "${genres}"
    printf '</movie>\n'
  } >"${base}.nfo"
  link_clip "${base}.mp4" "${index}"
  index=$((index + 1))
done

echo "writing ${episodes} episodes in ${series_count} series ..."
written=0
for ((s = 1; s <= series_count && written < episodes; s++)); do
  sn="$(printf '%04d' "${s}")"
  IFS='|' read -r rating genres <<<"${show_profiles[$((s % ${#show_profiles[@]}))]}"
  tag="${tags[$((s % ${#tags[@]}))]}"
  studio="Synthetic Network $((1 + s % 5))"
  year=$((1975 + (s * 11) % 48))
  name="Bulk Show ${sn}"
  sdir="${shows}/${name} (${year})"
  mkdir "${sdir}"
  {
    printf '%s\n<tvshow>\n' "${nfo_head}"
    printf '  <dateadded>2020-01-01 00:00:00</dateadded>\n  <title>%s</title>\n' "${name}"
    printf '  <plot>Synthetic bulk series. No real content.</plot>\n  <mpaa>%s</mpaa>\n  <year>%s</year>\n' "${rating}" "${year}"
    printf '  <premiered>%s-01-15</premiered>\n  <studio>%s</studio>\n  <tag>%s</tag>\n' "${year}" "${studio}" "${tag}"
    genres_xml "${genres}"
    printf '</tvshow>\n'
  } >"${sdir}/tvshow.nfo"
  for season in 1 2 3 4; do
    sedir="${sdir}/Season $(printf '%02d' "${season}")"
    mkdir "${sedir}"
    for ep in 1 2 3 4 5 6 7 8 9 10; do
      ((written < episodes)) || break 2
      code="S$(printf '%02d' "${season}")E$(printf '%02d' "${ep}")"
      base="${sedir}/${name} ${code}"
      {
        printf '%s\n<episodedetails>\n' "${nfo_head}"
        printf '  <dateadded>2020-01-01 00:00:00</dateadded>\n  <title>%s %s</title>\n  <showtitle>%s</showtitle>\n' "${name}" "${code}" "${name}"
        printf '  <season>%s</season>\n  <episode>%s</episode>\n' "${season}" "${ep}"
        printf '  <plot>Synthetic bulk episode. No real content.</plot>\n  <mpaa>%s</mpaa>\n' "${rating}"
        printf '  <year>%s</year>\n  <aired>%s-0%s-10</aired>\n  <studio>%s</studio>\n' "$((year + season - 1))" "$((year + season - 1))" "$((ep % 9 + 1))" "${studio}"
        genres_xml "${genres}"
        printf '</episodedetails>\n'
      } >"${base}.nfo"
      link_clip "${base}.mp4" "${index}"
      index=$((index + 1))
      written=$((written + 1))
    done
  done
done

[[ "${written}" -eq "${episodes}" ]] || die "expected ${episodes} episodes, wrote ${written}"
mv "${media}/.bulk-seeding" "${media}/.bulk-seeded"
complete=1
total="$(find "${media}" -name '*.mp4' | wc -l)"
echo "bulk items: ${films} films, ${written} episodes (${total} media files in the run, $(du -sh --apparent-size "${bases}" | cut -f1) of base clips; the links add none)"
