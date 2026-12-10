#!/usr/bin/env bash
# Generate synthetic clips and .nfo metadata: 8 series x 2 seasons x 4 episodes, and 30 films.
# Deterministic: names, ratings, genres, years and durations derive only from the index and SB_SEED.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${here}/lib.sh"

need ffmpeg
need cksum
resolve_dir

SB_SILENT="${SB_SILENT:-0}"
SB_SUBS="${SB_SUBS:-1}"
[[ "${SB_SUBS}" == 0 || "${SB_SUBS}" == 1 ]] || die "SB_SUBS must be 0 or 1"
[[ "${SB_SILENT}" == 0 || "${SB_SILENT}" == 1 ]] || die "SB_SILENT must be 0 or 1"
load_server_env "${SB_THROWAWAY_DIR}"
if [[ -n "$(find "${SB_THROWAWAY_DIR}/media" -name '*.mp4' -print -quit)" && "${SB_SILENT_REC}" != "${SB_SILENT}" ]]; then
  die "media in this run was seeded with SB_SILENT=${SB_SILENT_REC}; run down.sh and start over to change it"
fi
SB_SILENT_REC="${SB_SILENT}"
write_server_env "${SB_THROWAWAY_DIR}" "${SB_BIND}" "${SB_PORT}" "${SB_IMAGE}" "${SB_IMAGE_ID}"

SB_SEED="${SB_SEED:-1}"
SB_JOBS="${SB_JOBS:-8}"
[[ "${SB_JOBS}" =~ ^[1-9][0-9]?$ ]] || die "SB_JOBS must be a number from 1 to 99"

# SB_LONG=1: realistic lengths (episodes 20-25 min, films 80-100 min), so the engine can fill channels. Each clip is encoded
# once at a short length and looped to the full length without re-encoding (fast; about 1 MB per minute of video).
SB_LONG="${SB_LONG:-0}"
[[ "${SB_LONG}" == 0 || "${SB_LONG}" == 1 ]] || die "SB_LONG must be 0 or 1"
export SB_LONG

# SB_CLUSTER=1 (with SB_LONG=1): the same items with their years clustered (series 2014-2022, films 1985-2024). The planner builds a themed
# channel only from a pool holding 12 hours of airable runtime (the Fire's rule, `LineupDefaults.MIN_AIRABLE_RUNTIME_MS`); spread over 1955-2024
# and 1975-2021 the long seed's decade pools fall short of it, so only two themed channels fill; clustered, three do (and the first choice
# finalises however few fill, Fire #1246, so the Odds & Ends channels air in every case).
SB_CLUSTER="${SB_CLUSTER:-0}"
[[ "${SB_CLUSTER}" == 0 || "${SB_CLUSTER}" == 1 ]] || die "SB_CLUSTER must be 0 or 1"
[[ "${SB_CLUSTER}" == 0 || "${SB_LONG}" == 1 ]] || die "SB_CLUSTER=1 needs SB_LONG=1"
cluster_years=(2018 2019 2016 2014 2021 2020 2017 2022) # series A to H

media="${SB_THROWAWAY_DIR}/media"
shows="${media}/shows"
movies="${media}/movies"
mkdir -p "${shows}" "${movies}"

font="${SB_FONT:-$(fc-match -f '%{file}' monospace 2>/dev/null || true)}"
# The path is spliced into an ffmpeg filter string: reject characters that would break out of it.
for bad in "'" '\' ':' ',' ';' '[' ']'; do
  [[ "${font}" != *"${bad}"* ]] || die "font path must not contain ' \ : , ; [ or ]"
done
fontopt=""
[[ -n "${font}" && -f "${font}" ]] && fontopt="fontfile=${font}:"

# Seeded whole-number hash of a string.
hash() { printf '%s:%s' "${SB_SEED}" "$1" | cksum | cut -d' ' -f1; }

# One clip: out label duration_seconds. 640x360, 24 fps, H.264 + AAC (or video only when SB_SILENT=1).
make_clip() {
  local out="$1" label="$2" dur="$3" full="${4:-}" h freq
  local -a audio_in audio_out
  [[ -f "${out}" ]] && return 0
  h="$(hash "${label}")"
  freq=$((220 + h % 440))
  if [[ "${SB_SILENT}" == 1 ]]; then
    audio_in=()
    audio_out=(-an)
  else
    audio_in=(-f lavfi -i "sine=frequency=${freq}:sample_rate=48000:duration=${dur}")
    audio_out=(-c:a aac -b:a 40k -ac 2 -shortest)
  fi
  ffmpeg -hide_banner -loglevel error -nostdin -y \
    -f lavfi -i "testsrc2=size=640x360:rate=24:duration=${dur}" \
    "${audio_in[@]}" \
    -vf "drawtext=${fontopt}text='${label}':x=(w-text_w)/2:y=40:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=6,drawtext=${fontopt}text='%{pts\\:hms}':x=(w-text_w)/2:y=h-60:fontsize=30:fontcolor=yellow:box=1:boxcolor=black@0.6:boxborderw=6" \
    -c:v libx264 -preset veryfast -profile:v main -pix_fmt yuv420p -g 48 -keyint_min 48 -sc_threshold 0 \
    -b:v 110k -maxrate 150k -bufsize 300k -threads 2 \
    "${audio_out[@]}" \
    -map_metadata -1 -fflags +bitexact -movflags +faststart \
    "${out}.part.mp4" || return 1
  if [[ "${SB_LONG}" == 1 && -n "${full}" && "${full}" -gt "${dur}" ]]; then
    ffmpeg -hide_banner -loglevel error -nostdin -y -stream_loop -1 -i "${out}.part.mp4" -t "${full}" \
      -c copy -map_metadata -1 -movflags +faststart "${out}.long.mp4" \
      && mv "${out}.long.mp4" "${out}" && rm -f "${out}.part.mp4"
  else
    mv "${out}.part.mp4" "${out}"
  fi
  make_subtitles "${out}" "${full:-${dur}}"
}

# An English SubRip sidecar for a clip (#88), unless SB_SUBS=0: one synthetic line every 10 seconds that names its own
# start, so a screenshot shows the cue next to the picture's timecode. Jellyfin offers it as an external text track.
make_subtitles() {
  local out="$1" total="$2" srt t n=1
  [[ "${SB_SUBS}" == 0 ]] && return 0
  srt="${out%.*}.en.srt"
  [[ -f "${srt}" ]] && return 0
  : >"${srt}.part"
  for ((t = 0; t + 8 <= total; t += 10)); do
    printf '%d\n%s --> %s\nSynthetic subtitle %s\n\n' "${n}" "$(srt_time "${t}")" "$(srt_time "$((t + 8))")" \
      "$(srt_time "${t}" | cut -d, -f1)" >>"${srt}.part"
    n=$((n + 1))
  done
  mv "${srt}.part" "${srt}"
}

# Seconds as SubRip's HH:MM:SS,mmm.
srt_time() { printf '%02d:%02d:%02d,000' $(($1 / 3600)) $(($1 % 3600 / 60)) $(($1 % 60)); }
export -f make_clip make_subtitles srt_time hash
export SB_SEED SB_SILENT SB_SUBS fontopt

nfo_head='<?xml version="1.0" encoding="utf-8" standalone="yes"?>'
# Every item says it was added on 2020-01-01 (<dateadded>, read by Jellyfin's NFO reader as DateCreated). StationBreak schedules a day
# only from items added before that day began, so a library seeded minutes ago would otherwise be empty until tomorrow.

# genres_xml "A,B,C" -> <genre>A</genre>...
genres_xml() {
  local IFS=',' g
  for g in $1; do printf '  <genre>%s</genre>\n' "${g}"; done
}

jobs_file="$(mktemp)"
trap 'rm -f "${jobs_file}"' EXIT

# ---- Shows: letter|rating|genres|studio|year ----
series=(
  "A|TV-Y|Animation,Kids,Family|Synthetic Kids Network|2018"
  "B|TV-Y7|Animation,Adventure,Kids|Synthetic Kids Network|2019"
  "C|TV-G|Family,Comedy|Synthetic Family Channel|2016"
  "D|TV-PG|Comedy,Animation|Synthetic Comedy Network|2014"
  "E|TV-PG|Documentary,Family|Synthetic Nature Network|2021"
  "F|TV-14|Drama,Mystery|Synthetic Prime Network|2020"
  "G|TV-14|Science Fiction,Action,Adventure|Synthetic Prime Network|2017"
  "H|TV-MA|Drama,Crime,Thriller|Synthetic Premium Network|2022"
)

seasons=2
if [[ "${SB_LONG}" == 1 ]]; then
  seasons=3
  # letter|rating|genres|studio|year|tag|minutes  (mirrors the sister Roku app's built-in synthetic library)
  series=(
    "A|TV-PG|Comedy|Synthetic Studio 2|1998|sitcom|30"
    "B|TV-14|Drama|Synthetic Studio 3|2012|prestige|50"
    "C|TV-14|Crime,Mystery|Synthetic Studio 1|1987|detective|45"
    "D|TV-Y7|Animation,Comedy|Synthetic Studio 2|2004|cartoon|30"
    "E|TV-PG|Reality|Synthetic Studio 3|2016|reality tv|42"
    "F|TV-G|Documentary|Synthetic Studio 1|2021|history|48"
    "G|TV-14|Science Fiction|Synthetic Studio 2|1993|space|44"
    "H|TV-PG|Comedy,Talk|Synthetic Studio 3|1975|talk show|30"
  )
fi

for entry in "${series[@]}"; do
  IFS='|' read -r letter rating genres studio year tag minutes <<<"${entry}"
  if [[ "${SB_CLUSTER}" == 1 ]]; then
    letter_index=$(($(printf '%d' "'${letter}") - 65))
    year="${cluster_years[${letter_index}]}"
  fi
  name="Synthetic Show ${letter}"
  sdir="${shows}/${name} (${year})"
  mkdir -p "${sdir}"
  cat >"${sdir}/tvshow.nfo" <<NFO
${nfo_head}
<tvshow>
  <dateadded>2020-01-01 00:00:00</dateadded>
  <title>${name}</title>
  <plot>Synthetic test series. No real content.</plot>
  <mpaa>${rating}</mpaa>
  <year>${year}</year>
  <premiered>${year}-01-15</premiered>
  <studio>${studio}</studio>
$(genres_xml "${genres}")
$( [[ -n "${tag}" ]] && printf '  <tag>%s</tag>\n' "${tag}" )
</tvshow>
NFO
  for season in $(seq 1 "${seasons}"); do
    sedir="${sdir}/Season $(printf '%02d' "${season}")"
    mkdir -p "${sedir}"
    for ep in 1 2 3 4; do
      code="S$(printf '%02d' "${season}")E$(printf '%02d' "${ep}")"
      base="${sedir}/${name} ${code}"
      label="${name} - ${code}"
      dur=$((120 + $(hash "${label}") % 241))
      full=$((1200 + $(hash "${label}") % 301))
      [[ -n "${minutes}" ]] && full=$((minutes * 60))
      cat >"${base}.nfo" <<NFO
${nfo_head}
<episodedetails>
  <dateadded>2020-01-01 00:00:00</dateadded>
  <title>${name} ${code}</title>
  <showtitle>${name}</showtitle>
  <season>${season}</season>
  <episode>${ep}</episode>
  <plot>Synthetic episode. No real content.</plot>
  <mpaa>${rating}</mpaa>
  <year>$((year + season - 1))</year>
  <aired>$((year + season - 1))-0${ep}-10</aired>
  <studio>${studio}</studio>
$(genres_xml "${genres}")
</episodedetails>
NFO
      printf '%s\t%s\t%s\t%s\n' "${base}.mp4" "${label}" "${dur}" "${full}" >>"${jobs_file}"
    done
  done
done

# ---- Movies: 10 patterns rating|genres, cycled; studio and year derived from the index ----
patterns=(
  "G|Animation,Family"
  "PG|Animation,Adventure,Comedy"
  "TV-G|Family,Comedy"
  "PG|Family,Adventure"
  "PG-13|Action,Adventure"
  "PG-13|Comedy,Romance"
  "TV-14|Drama,Romance"
  "PG-13|Science Fiction,Thriller"
  "R|Drama,Crime"
  "R|Horror,Thriller"
)

if [[ "${SB_LONG}" == 1 ]]; then
  # rating|genres, used by number mod 10 (mirrors the film profiles of the sister Roku app's synthetic library)
  patterns=(
    "PG-13|Comedy"
    "R|Drama"
    "PG-13|Action"
    "PG-13|Science Fiction"
    "R|Thriller"
    "PG-13|Comedy,Romance"
    "G|Family,Kids"
    "G|Family,Animation,Kids"
    "G|Family,Animation,Kids"
    "G|Fantasy,Family,Kids"
  )
fi

studios=("Synthetic Pictures" "Synthetic Animation Studio" "Synthetic Family Films" "Synthetic Independent" "Synthetic Entertainment" "Synthetic Classics")
for i in $(seq 1 30); do
  n="$(printf '%02d' "${i}")"
  if [[ "${SB_LONG}" == 1 ]]; then
    IFS='|' read -r rating genres <<<"${patterns[$((i % 10))]}"
    studio="Synthetic Studio $((1 + i % 3))"
    year=$((1955 + (i * 7) % 70))
    [[ "${SB_CLUSTER}" == 1 ]] && year=$((1985 + (i * 7) % 40))
  else
    IFS='|' read -r rating genres <<<"${patterns[$(((i - 1) % 10))]}"
    # Three overrides add TV-rated films so the whole US ladder is present.
    case "${i}" in
      4) rating="TV-Y7" ;;
      13) rating="TV-PG" ;;
      30) rating="TV-MA" ;;
    esac
    studio="${studios[$(((i - 1) % 6))]}"
    year=$((1985 + (i * 7) % 40))
  fi
  name="Synthetic Film ${n}"
  mdir="${movies}/${name} (${year})"
  mkdir -p "${mdir}"
  base="${mdir}/${name} (${year})"
  cat >"${base}.nfo" <<NFO
${nfo_head}
<movie>
  <dateadded>2020-01-01 00:00:00</dateadded>
  <title>${name}</title>
  <plot>Synthetic test film. No real content.</plot>
  <mpaa>${rating}</mpaa>
  <year>${year}</year>
  <premiered>${year}-06-01</premiered>
  <studio>${studio}</studio>
$(genres_xml "${genres}")
</movie>
NFO
  label="${name}"
  dur=$((120 + $(hash "${label}") % 241))
  full=$((4800 + $(hash "${label}") % 1201))
  [[ "${SB_LONG}" == 1 ]] && full=$(( (80 + (i * 13) % 50) * 60 ))
  printf '%s\t%s\t%s\t%s\n' "${base}.mp4" "${label}" "${dur}" "${full}" >>"${jobs_file}"
done

total="$(wc -l <"${jobs_file}")"
echo "encoding ${total} clips with ${SB_JOBS} parallel jobs ..."
xargs -a "${jobs_file}" -d '\n' -P "${SB_JOBS}" -I{} bash -c 'IFS=$'"'"'\t'"'"' read -r o l d f <<<"$1"; make_clip "$o" "$l" "$d" "$f"' _ {}

find "${media}" -name '*.part.mp4' -delete
# How much airable runtime this seed holds, against the planner's 12-hour floor per channel pool (see SB_CLUSTER above).
awk -F '\t' -v long="${SB_LONG}" '{ s += (long == 1 && $4 > $3) ? $4 : $3 } END {
  printf "seed runtime: %.1f hours\n", s / 3600
  if (s < 43200) print "note: under 12 hours: no themed channel can fill from this seed (only the Odds & Ends); use SB_LONG=1 SB_CLUSTER=1"
}' "${jobs_file}"
clips="$(find "${media}" -name '*.mp4' | wc -l)"
echo "clips: ${clips} ($(du -sh "${media}" | cut -f1) total)"
[[ "${clips}" -eq "${total}" ]] || die "expected ${total} clips, found ${clips}"
