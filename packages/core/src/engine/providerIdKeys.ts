// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Ported from ProviderIdKeys.kt. The provider id keys the rule engine reads (the kid hold's bump list, ADR-0029), lower case,
// as `SeriesInfo` cleans them. The bump list may only name these; every other key the server sends (zap2it, tvrage, plugin
// ids) is never read, so the snapshot does not carry it. One tuple names them: the key type, the set and the bump list's
// entry type all come from it (#218).
export const PROVIDER_ID_KEYS = Object.freeze([
  "imdb",
  "tmdb",
  "tvdb",
] as const);

/** One of the keys the engine reads. */
export type ProviderIdKey = (typeof PROVIDER_ID_KEYS)[number];

export const PROVIDER_ID_KEYS_ENGINE: ReadonlySet<string> = new Set(
  PROVIDER_ID_KEYS,
);

/**
 * The ids a snapshot may carry for one series or item: only the engine's keys, matched **exactly** (a key that is not exactly
 * `imdb`, `tmdb` or `tvdb` is dropped, as the client's own cleaning already lower-cases real keys; case-folding is not in
 * the reference and would be a change of its own), a value kept whole and never trimmed. A key that is not a string is
 * skipped. Every snapshot producer uses this one filter.
 */
export function pickEngineProviderIds(
  ids: Iterable<readonly [unknown, string]>,
): Map<string, string> {
  const picked = new Map<string, string>();
  for (const [key, value] of ids) {
    if (typeof key === "string" && PROVIDER_ID_KEYS_ENGINE.has(key)) {
      picked.set(key, value);
    }
  }
  return picked;
}
