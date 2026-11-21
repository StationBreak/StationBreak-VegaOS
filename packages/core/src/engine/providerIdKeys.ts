// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Ported from ProviderIdKeys.kt. The provider id keys the rule engine reads (the kid hold's bump list, ADR-0029), lower case,
// as `SeriesInfo` cleans them. The bump list may only name these; every other key the server sends (zap2it, tvrage, plugin
// ids) is never read, so the snapshot does not carry it.
export const PROVIDER_ID_KEYS_ENGINE: ReadonlySet<string> = new Set([
  "imdb",
  "tmdb",
  "tvdb",
]);
