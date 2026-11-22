// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { RuleSeries } from "../model/types";
import { PROVIDER_ID_KEYS, type ProviderIdKey } from "./providerIdKeys";

// Ported from KidBumpList.kt. The hand-kept bump-to-family list (#990, ADR-0029): kid-rated series that must not air on kids
// channels although nothing else vetoes them. A listed series is `family` instead of `kids`; the list never moves a title
// down, so a listed id on a series whose rating is TV-14 or above leaves it where its rating put it. Frozen under
// `KID_HOLD_VERSION_NAME`. Not a general exclusions library: an entry needs a reason, a provider id and a test.
//
// A series matches when one of its provider ids (`RuleSeries.providerIds`; keys of `PROVIDER_ID_KEYS_ENGINE`) equals one of
// the entry's. The title is never the match, so a mis-scraped or renamed title cannot hit. Episodes follow their known
// series; a movie or an episode whose series is unknown is never listed.

/** One listed series: `reason` in a line, and at least one id in `ids` (key to value). */
export interface KidBumpEntry {
  readonly reason: string;
  readonly ids: Readonly<Partial<Record<ProviderIdKey, string>>>;
}

/** The entries. Each is commented with its title and year, which are for people only. */
export const KID_BUMP_ENTRIES: readonly KidBumpEntry[] = [
  // The Ren & Stimpy Show (1991, Nickelodeon). Ids from thetvdb.com, themoviedb.org and imdb.com.
  {
    reason:
      "Gross-out humor and innuendo under a TV-Y7; not a kids-band promise.",
    ids: { tvdb: "76088", tmdb: "504", imdb: "tt0101178" },
  },
];

// The listed ids by key, read through the closed `PROVIDER_ID_KEYS` tuple. A bad entry (a key outside the tuple, an empty or
// non-string value, no id at all) throws when this module loads, so a listed series cannot be silently left on the kids band
// by a mistyped list. A series is on the list when one of its ids has a listed value under the same key; exact match.
const LISTED: ReadonlyMap<string, ReadonlySet<string>> = (() => {
  const byKey = new Map<string, Set<string>>();
  for (const entry of KID_BUMP_ENTRIES) {
    const known: readonly string[] = PROVIDER_ID_KEYS;
    for (const key of Object.keys(entry.ids)) {
      if (!known.includes(key)) {
        throw new TypeError(`Kid bump list: unknown id key "${key}"`);
      }
    }
    let ids = 0;
    for (const key of PROVIDER_ID_KEYS) {
      const value: unknown = entry.ids[key];
      if (value === undefined) continue;
      if (typeof value !== "string" || value === "") {
        throw new TypeError(
          `Kid bump list: bad ${key} id in "${entry.reason}"`,
        );
      }
      const values = byKey.get(key) ?? new Set<string>();
      values.add(value);
      byKey.set(key, values);
      ids += 1;
    }
    if (ids === 0) {
      throw new TypeError(`Kid bump list: no id in "${entry.reason}"`);
    }
  }
  return byKey;
})();

/**
 * Whether `series` is on the list; null (no known series) never is. A series whose `providerIds` is not a Map is a broken
 * snapshot and throws `TypeError`, rather than reading as "not listed" (which would leave a listed title on the kids band):
 * the throw reaches the pool evaluator and the day build, which do not catch it as a refusal, so nothing airs from that
 * build. A non-string key or value never matches.
 */
export function bumpListLists(series: RuleSeries | null): boolean {
  if (series === null) return false;
  const ids: unknown = series.providerIds;
  // The snapshot builds a real Map (`pickEngineProviderIds`); anything else is a broken snapshot, not an unlisted series.
  if (!(ids instanceof Map)) {
    throw new TypeError("A series' providerIds must be a Map");
  }
  for (const [key, value] of ids) {
    if (typeof key !== "string" || typeof value !== "string") continue;
    if (LISTED.get(key)?.has(value) === true) return true;
  }
  return false;
}
