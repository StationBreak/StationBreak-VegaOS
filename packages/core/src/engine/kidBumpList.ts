// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { RuleSeries } from "../model/types";
import type { ProviderIdKey } from "./providerIdKeys";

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

// Every listed id as "key:value", built once: a series is on the list when one of its ids is in it. The keys are the engine's
// (no colon), so a value with a colon cannot be taken for another key and value.
const LISTED: ReadonlySet<string> = new Set(
  KID_BUMP_ENTRIES.flatMap((entry) =>
    Object.entries(entry.ids).map(([key, value]) => `${key}:${value}`),
  ),
);

/**
 * Whether `series` is on the list; null (no known series) never is. A series whose `providerIds` is not a Map is a broken
 * snapshot and throws `TypeError`, rather than reading as "not listed" (which would leave a listed title on the kids band).
 */
export function bumpListLists(series: RuleSeries | null): boolean {
  if (series === null) return false;
  const ids: unknown = series.providerIds;
  if (!(ids instanceof Map)) {
    throw new TypeError("A series' providerIds must be a Map");
  }
  if (ids.size === 0) return false;
  for (const [key, value] of ids) {
    if (LISTED.has(`${String(key)}:${String(value)}`)) return true;
  }
  return false;
}
