// What the reference reader (Kotlin, compiled to JS and run on the pinned commit) makes of each published example
// file: "ok", "invalid|<reason>", "unsupported|<reason>|rules" (or "norules" when no rules are attached) or
// "update|<version>". Names are relative to docs/rules-format/examples. Regenerate from the reference, never by hand.
export const EXAMPLE_RESULTS: Readonly<Record<string, string>> = {
  "broadcast-day-offset-nepal.json": "ok",
  "broadcast-day-offset.json": "ok",
  "collection.json": "ok",
  "exclusion.json": "ok",
  "filler-between-every-n.json":
    "unsupported|filler mode 'betweenEveryN' is not scheduled here|rules",
  "filler-none.json": "ok",
  "filler-pad-to-grid.json":
    "unsupported|filler mode 'padToGrid' is not scheduled here|rules",
  "filler-tag-source.json":
    "unsupported|filler mode 'padToGrid' is not scheduled here|rules",
  "forward-compat-extras.json": "ok",
  "full.json":
    "unsupported|filler mode 'betweenEveryN' is not scheduled here|rules",
  "genre-with-max-rating.json": "ok",
  "library-only.json": "ok",
  "name-100-code-points.json": "ok",
  "ordering-chronological.json": "ok",
  "ordering-random-in-order.json": "ok",
  "ordering-shuffle.json": "ok",
  "series.json": "ok",
  "tag.json": "ok",
  "timing-grid-and-grace.json": "ok",
  "timing-unaligned.json": "ok",
  "year-range.json": "ok",
  "invalid/align-to-grid-string.json":
    "invalid|timing.alignToGrid must be true or false",
  "invalid/block-length-0.json":
    "invalid|timing.blockLength must be from 1 to 100",
  "invalid/block-length-101.json":
    "invalid|timing.blockLength must be from 1 to 100",
  "invalid/ceiling-off-ladder.json":
    "invalid|maxRating is not a rating on the ladder",
  "invalid/epoch-hours-5.json": "invalid|timing.epochHours must be on the list",
  "invalid/filler-between-every-n-missing-n.json":
    "invalid|filler.every is required for betweenEveryN",
  "invalid/filler-mode-kebab-case.json":
    "unsupported|filler mode 'pad-to-grid' is not known to this version|norules",
  "invalid/format-version-zero.json": "invalid|formatVersion must be 1 or more",
  "invalid/grace-hours-49.json":
    "invalid|timing.graceHours must be from 0 to 48",
  "invalid/grid-60-start-half-hour.json":
    "invalid|timing.broadcastDay.start must be on the hour when timing.gridMinutes is 60",
  "invalid/grid-minutes-45.json":
    "invalid|timing.gridMinutes must be 15, 30 or 60",
  "invalid/hyphenated-id.json":
    "invalid|sources[0].id must be 32 lower-case hexadecimal characters",
  "invalid/max-rating-null.json": "invalid|maxRating must be a string",
  "invalid/min-runtime-seconds-0.json":
    "invalid|timing.minRuntimeSeconds must be from 1 to 3600",
  "invalid/missing-format-version.json":
    "invalid|formatVersion must be a whole number of 1 or more",
  "invalid/missing-seed.json": "invalid|seed is missing",
  "invalid/missing-timing.json": "invalid|timing is missing",
  "invalid/missing-utc-offset.json":
    "invalid|timing.broadcastDay.utcOffsetMinutes is missing",
  "invalid/name-101-code-points.json":
    "invalid|name must be 1 to 100 characters",
  "invalid/no-sources.json": "invalid|sources must have at least 1 entry",
  "invalid/offset-not-multiple-of-15.json":
    "invalid|timing.broadcastDay.utcOffsetMinutes must be a multiple of 15",
  "invalid/offset-out-of-range.json":
    "invalid|timing.broadcastDay.utcOffsetMinutes must be from -720 to 840",
  "invalid/ordering-mode-upper-case.json":
    "unsupported|ordering mode 'SHUFFLE' is not known to this version|norules",
  "invalid/seed-leading-zeros.json":
    "invalid|seed must be a decimal string from 0 to 18446744073709551615, with no leading zeros",
  "invalid/seed-negative.json":
    "invalid|seed must be a decimal string from 0 to 18446744073709551615, with no leading zeros",
  "invalid/seed-not-a-string.json":
    "invalid|seed must be a decimal string from 0 to 18446744073709551615, with no leading zeros",
  "invalid/start-not-on-grid.json":
    "invalid|timing.broadcastDay.start must be HH:MM on a half hour",
  "invalid/unknown-source-kind.json":
    "unsupported|source kind 'playlist' is not known to this version|norules",
  "invalid/uppercase-id.json":
    "invalid|sources[0].id must be 32 lower-case hexadecimal characters",
  "invalid/v3-feature-in-v2.json":
    "unsupported|source kind 'studio' is not known to this version|norules",
  "invalid/wrong-type.json": "invalid|sources must be a list",
  "v2/filters.json": "ok",
  "v2/full.json": "ok",
  "v2/in-order.json": "ok",
  "v2/item-source.json": "ok",
  "v2/rotation.json": "ok",
  "v2/shuffle-caps.json": "ok",
  "v2/invalid/caps-eleven.json":
    "invalid|ordering.caps.film must be from 1 to 10",
  "v2/invalid/caps-short-epoch.json": "invalid|Caps need a 24-hour epoch",
  "v2/invalid/caps-zero.json":
    "invalid|ordering.caps.series must be from 1 to 10",
  "v2/invalid/filters-empty-genres.json":
    "invalid|filters.genres must have at least 1 entry",
  "v2/invalid/filters-kind-season.json":
    "unsupported|filter kind 'season' is not known to this version|norules",
  "v2/invalid/filters-runtime-min-over-max.json":
    "invalid|filters.runtime.maxMinutes must not be below minMinutes",
  "v2/invalid/filters-years-reversed.json":
    "invalid|filters.years.to must not be lower than filters.years.from",
  "v2/invalid/item-source-upper-case-id.json":
    "invalid|sources[1].id must be 32 lower-case hexadecimal characters",
  "v2/invalid/v1-file-in-order.json":
    "unsupported|ordering mode 'inOrder' is not known to this version|norules",
  "v2/invalid/v1-file-item-source.json":
    "unsupported|source kind 'item' is not known to this version|norules",
  "v2/invalid/v1-file-rotation.json":
    "unsupported|ordering mode 'rotation' is not known to this version|norules",
  "v3/curated-tuned.json": "ok",
  "v3/curated.json": "ok",
  "v3/filters-tags-studios.json": "ok",
  "v3/not-genres.json": "ok",
  "v3/runtime-kind-window-with-unknown-field.json": "ok",
  "v3/runtime-per-kind.json": "ok",
  "v3/studio.json": "ok",
};
