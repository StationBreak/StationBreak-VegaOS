#!/usr/bin/env bash
# Generate a LARGE synthetic library of metadata-only items: SB_BULK_ITEMS films and episodes (default 10000), for the scale checks
# (#100: first full sync time and memory, the lineup build and the guide with thousands of items; #185: cold launches on a big library).
# Synthetic data only. Deterministic: names, ratings, genres, years, studios and lengths derive only from the index and SB_SEED.
#
# "Metadata-only": every item is a .nfo (the library reads local .nfo files only) plus a media file that is a HARD LINK to one of
# three small base clips (about 22, 44 and 95 minutes, encoded once at 160x90 and looped without re-encoding), so ten thousand items
# take about as much disk as three clips. The server probes each file for its real length, so the runtimes are the base clips' and the
# planner sees realistic lengths; nothing here is meant to be played at its labelled content (every item shows the same test picture).
# Run after up.sh and before configure.sh, instead of or together with seed-media.sh.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${here}/lib.sh"

need ffmpeg
need cksum
resolve_dir

SB_BULK_ITEMS="${SB_BULK_ITEMS:-10000}"
[[ "${SB_BULK_ITEMS}" =~ ^[1-9][0-9]{0,4}$ && "${SB_BULK_ITEMS}" -le 50000 ]] || die "SB_BULK_ITEMS must be a number from 1 to 50000"
SB_SEED="${SB_SEED:-1}"
SB_SILENT="${SB_SILENT:-0}"
[[ "${SB_SILENT}" == 0 || "${SB_SILENT}" == 1 ]] || die "SB_SILENT must be 0 or 1"
load_server_env "${SB_THROWAWAY_DIR}"
if [[ -n "$(find "${SB_THROWAWAY_DIR}/media" -name '*.mp4' -print -quit 2>/dev/null)" && "${SB_SILENT_REC}" != "${SB_SILENT}" ]]; then
  die "media in this run was seeded with SB_SILENT=${SB_SILENT_REC}; run down.sh and start over to change it"
fi
SB_SILENT_REC="${SB_SILENT}"
write_server_env "${SB_THROWAWAY_DIR}" "${SB_BIND}" "${SB_PORT}" "${SB_IMAGE}" "${SB_IMAGE_ID}"

media="${SB_THROWAWAY_DIR}/media"
shows="${media}/shows"
movies="${media}/movies"
bases="${SB_THROWAWAY_DIR}/bulk-bases"
mkdir -p "${shows}" "${movies}" "${bases}"
# Hard links need the clips and the items on one file system: the bases sit in the same run directory.
[[ ! -e "${SB_THROWAWAY_DIR}/.bulk-seeded" ]] || die "already seeded in bulk; run down.sh and start over"

# Seeded whole-number hash of a string.
hash() { printf '%s:%s' "${SB_SEED}" "$1" | cksum | cut -d' ' -f1; }

# A base clip: out minutes. 160x90, 2 fps, H.264 (video only with SB_SILENT=1, else a quiet AAC track), encoded 30 s then looped to length.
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
    "${audio_out[@]}" -map_metadata -1 -fflags +bitexact -movflags +faststart "${out}.part.mp4"
  ffmpeg -hide_banner -loglevel error -nostdin -y -stream_loop -1 -i "${out}.part.mp4" -t "$((minutes * 60))" \
    -c copy -map_metadata -1 -movflags +faststart "${out}.long.mp4"
  mv "${out}.long.mp4" "${out}" && rm -f "${out}.part.mp4"
}
echo "encoding 3 base clips ..."
make_base "${bases}/short.mp4" 22
make_base "${bases}/medium.mp4" 44
make_base "${bases}/long.mp4" 95

nfo_head='<?xml version="1.0" encoding="utf-8" standalone="yes"?>'
# Every item says it was added on 2020-01-01 (<dateadded>), as seed-media.sh does: StationBreak schedules a day only from items added before
# that day began.

genres_xml() {
  local IFS=',' g
  for g in $1; do printf '  <genre>%s</genre>\n' "${g}"; done
}

# rating|genres|studio-count profiles, used by index mod their count.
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

# link_clip DEST LABEL: DEST is a hard link to one of the three base clips, chosen by the label's hash.
link_clip() {
  local pick
  case $(($(hash "$2") % 3)) in
    0) pick=short ;;
    1) pick=medium ;;
    *) pick=long ;;
  esac
  ln "${bases}/${pick}.mp4" "$1"
}

echo "writing ${films} films ..."
for ((i = 1; i <= films; i++)); do
  n="$(printf '%05d' "${i}")"
  IFS='|' read -r rating genres <<<"${film_profiles[$((i % ${#film_profiles[@]}))]}"
  studio="Synthetic Studio $((1 + i % 7))"
  year=$((1975 + (i * 7) % 50))
  name="Bulk Film ${n}"
  mdir="${movies}/${name} (${year})"
  mkdir -p "${mdir}"
  base="${mdir}/${name} (${year})"
  {
    printf '%s\n<movie>\n' "${nfo_head}"
    printf '  <dateadded>2020-01-01 00:00:00</dateadded>\n  <title>%s</title>\n' "${name}"
    printf '  <plot>Synthetic bulk film. No real content.</plot>\n  <mpaa>%s</mpaa>\n  <year>%s</year>\n' "${rating}" "${year}"
    printf '  <premiered>%s-06-01</premiered>\n  <studio>%s</studio>\n' "${year}" "${studio}"
    genres_xml "${genres}"
    printf '</movie>\n'
  } >"${base}.nfo"
  link_clip "${base}.mp4" "${name}"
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
  mkdir -p "${sdir}"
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
    mkdir -p "${sedir}"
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
      link_clip "${base}.mp4" "${name} ${code}"
      written=$((written + 1))
    done
  done
done

: >"${SB_THROWAWAY_DIR}/.bulk-seeded"
total="$(find "${media}" -name '*.mp4' | wc -l)"
echo "bulk items: ${films} films, ${written} episodes (${total} media files in the run, $(du -sh --apparent-size "${bases}" | cut -f1) of base clips; the links add none)"
[[ "${written}" -eq "${episodes}" ]] || die "expected ${episodes} episodes, wrote ${written}"
