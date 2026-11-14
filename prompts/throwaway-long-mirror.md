Edit ONLY tools/throwaway-server/seed-media.sh. Use search/replace edits. Default behaviour (SB_LONG=0) must stay exactly as it is now.

Goal: with SB_LONG=1 the library must mirror the Roku app's built-in synthetic library (known to fill at least 5 channels): same genres, tags, ratings, years and lengths. Only the SB_LONG=1 path changes.

1. Series. Right after the existing `series=( ... )` array, add:

   if [[ "${SB_LONG}" == 1 ]]; then
     # letter|rating|genres|studio|year|tag|minutes  (mirrors the Roku app's SyntheticSnapshot.bs)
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

   In the loop over series, change the read to
   IFS='|' read -r letter rating genres studio year tag minutes <<<"${entry}"
   (tag and minutes are empty for the default table).

2. In the series' tvshow.nfo heredoc, add a line `$( [[ -n "${tag}" ]] && printf '  <tag>%s</tag>\n' "${tag}" )` just before `</tvshow>`.

3. Seasons: the loop `for season in 1 2; do` becomes `for season in $(seq 1 "${seasons}"); do`, with `seasons=2` set before the series loop, and `[[ "${SB_LONG}" == 1 ]] && seasons=3`.

4. Episode length: the line `full=$((1200 + $(hash "${label}") % 301))` becomes:
   full=$((1200 + $(hash "${label}") % 301))
   [[ -n "${minutes}" ]] && full=$((minutes * 60))

5. Films. Right after the existing `patterns=( ... )` array, add:

   if [[ "${SB_LONG}" == 1 ]]; then
     # rating|genres, used by number mod 10 (mirrors SyntheticFilmProfiles in the Roku app)
     patterns=(
       "G|Fantasy,Family,Kids"
       "PG-13|Comedy"
       "R|Drama"
       "PG-13|Action"
       "PG-13|Science Fiction"
       "R|Thriller"
       "PG-13|Comedy,Romance"
       "G|Family,Kids"
       "G|Family,Animation,Kids"
       "G|Family,Animation,Kids"
     )
   fi

   In the film loop, when SB_LONG is 1:
   - pick the pattern with index `i % 10` instead of `(i - 1) % 10`;
   - skip the three TV-rating overrides (the `case "${i}" in ... esac` block);
   - studio="Synthetic Studio $((1 + i % 3))";
   - year=$((1955 + (i * 7) % 70));
   - full=$(( (80 + (i * 13) % 50) * 60 )) instead of the hash-based film length.
   Keep the default path exactly as it is.
