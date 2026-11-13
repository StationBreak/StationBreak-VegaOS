Edit ONLY tools/throwaway-server/seed-media.sh and tools/throwaway-server/README.md. Use search/replace edits.

Goal: an opt-in mode with realistic durations, because StationBreak's engine needs at least 12 hours of airable runtime per channel and 5 channels, and the default clips (2 to 6 minutes) can never qualify.

1. In seed-media.sh, after the line `SB_JOBS="${SB_JOBS:-8}"` and its check line, add:

   # SB_LONG=1: realistic lengths (episodes 20-25 min, films 80-100 min), so the engine can fill channels. Each clip is encoded
   # once at a short length and looped to the full length without re-encoding (fast; about 1 MB per minute of video).
   SB_LONG="${SB_LONG:-0}"
   [[ "${SB_LONG}" == 0 || "${SB_LONG}" == 1 ]] || die "SB_LONG must be 0 or 1"
   export SB_LONG

2. In `make_clip`, after the existing ffmpeg encode produces "${out}", when SB_LONG is 1 and a 4th argument `full` (seconds) is given and larger than dur, loop it: replace the final `&& mv "${out}.part.mp4" "${out}"` handling so that:
   - the encode writes "${out}.part.mp4" as now;
   - if [[ "${SB_LONG}" == 1 && -n "${4:-}" && "${4}" -gt "${dur}" ]], run
     ffmpeg -hide_banner -loglevel error -nostdin -y -stream_loop -1 -i "${out}.part.mp4" -t "${4}" -c copy -map_metadata -1 -movflags +faststart "${out}.long.mp4" && mv "${out}.long.mp4" "${out}" && rm -f "${out}.part.mp4"
   - otherwise mv "${out}.part.mp4" "${out}" as now.
   Change the local declaration to `local out="$1" label="$2" dur="$3" full="${4:-}" h freq` and use "${full}" in the check.

3. Where an EPISODE's duration is set (`dur=$((120 + $(hash "${label}") % 241))` inside the season/episode loop), add right after it:
   full=$((1200 + $(hash "${label}") % 301))
   Where a FILM's duration is set (the same line after `label="${name}"`), add right after it:
   full=$((4800 + $(hash "${label}") % 1201))
   In both places change the job line from
   printf '%s\t%s\t%s\n' "${base}.mp4" "${label}" "${dur}" >>"${jobs_file}"
   to
   printf '%s\t%s\t%s\t%s\n' "${base}.mp4" "${label}" "${dur}" "${full}" >>"${jobs_file}"

4. The xargs line reads the job fields with `read -r o l d`; change it to `read -r o l d f` and call `make_clip "$o" "$l" "$d" "$f"`.

5. README.md: add a row to the variables table: | `SB_LONG` | unset (0) | `1` makes realistic lengths (episodes 20-25 min, films 80-100 min) so the engine can fill channels; about 4 GB. |
