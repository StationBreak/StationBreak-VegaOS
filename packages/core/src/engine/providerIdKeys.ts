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

// ASCII A-Z only: `toLowerCase` also folds a few non-ASCII letters (a dotted capital I, the Kelvin sign) to ASCII ones, which
// would let a key that is not an engine key become one.
function asciiLower(key: string): string {
  let out = "";
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    out += c >= 0x41 && c <= 0x5a ? String.fromCharCode(c + 0x20) : key[i];
  }
  return out;
}

/**
 * The ids a snapshot may carry for one series or item: only the engine's keys, with each key lower-cased (ASCII) here at the
 * boundary, so the filter does not depend on the client having cleaned them. A value is kept whole, never trimmed; the first
 * of two keys that fold to the same one wins. Every snapshot producer uses this one filter.
 */
export function pickEngineProviderIds(
  ids: Iterable<readonly [string, string]>,
): Map<string, string> {
  const picked = new Map<string, string>();
  for (const [key, value] of ids) {
    const folded = asciiLower(key);
    if (PROVIDER_ID_KEYS_ENGINE.has(folded) && !picked.has(folded)) {
      picked.set(folded, value);
    }
  }
  return picked;
}
