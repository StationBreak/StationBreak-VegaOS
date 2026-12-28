// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The value rows of the builder's Only include page (Fire `BuilderChoices`): OK takes the next choice, and past the last
// is "Any" again; Left and Right take one step and stop at the ends.

import {
  ratingCeilings,
  ratingTier,
  type DraftFilters,
  type FamilyTier,
  type OnlyKind,
} from "@stationbreak/core";

const YEARS: readonly (readonly [number, number])[] = Array.from(
  { length: 11 },
  (_, i) => [1920 + 10 * i, 1929 + 10 * i] as const,
);

const RUNTIMES: readonly (readonly [number | null, number | null])[] = [
  [null, 30],
  [30, 60],
  [60, 90],
  [90, 120],
  [120, null],
];

const ONLY: readonly OnlyKind[] = ["films", "shows"];

// -1 is "Any"; a stored value the list does not have turns from there. With no `by` it is OK's turn, which goes round.
function stepped<T>(
  list: readonly T[],
  at: number,
  by?: -1 | 1,
): T | undefined {
  const to = at + (by ?? 1);
  if (to < list.length) return list[to];
  return by === undefined ? undefined : list[list.length - 1];
}

export function yearsTurned(f: DraftFilters, by?: -1 | 1): DraftFilters {
  const next = stepped(
    YEARS,
    YEARS.findIndex(([a, b]) => a === f.yearFrom && b === f.yearTo),
    by,
  );
  return { ...f, yearFrom: next?.[0] ?? null, yearTo: next?.[1] ?? null };
}

export function runtimeTurned(f: DraftFilters, by?: -1 | 1): DraftFilters {
  const next = stepped(
    RUNTIMES,
    RUNTIMES.findIndex(([a, b]) => a === f.minMinutes && b === f.maxMinutes),
    by,
  );
  return { ...f, minMinutes: next?.[0] ?? null, maxMinutes: next?.[1] ?? null };
}

export function onlyTurned(f: DraftFilters, by?: -1 | 1): DraftFilters {
  const next = stepped(ONLY, f.only === null ? -1 : ONLY.indexOf(f.only), by);
  return { ...f, only: next ?? null };
}

/** The ladder's tiers, lowest first, then no ceiling for a grown-up channel; a family channel always keeps one. Left
 * never goes round to it. */
export function ratingTurned(
  f: DraftFilters,
  tier: FamilyTier | null,
  by?: -1 | 1,
): DraftFilters {
  const tiers = ratingCeilings(tier);
  const at = ratingTier(f.maxRating, tier) ?? tiers.length;
  const last = tier === null ? tiers.length : tiers.length - 1;
  const to = at + (by ?? 1);
  const past = by === undefined ? 0 : last;
  return { ...f, maxRating: tiers[to > last ? past : Math.max(0, to)] ?? null };
}

export function yearsText(f: DraftFilters): string {
  return f.yearFrom === null || f.yearTo === null
    ? "Any"
    : `${f.yearFrom} to ${f.yearTo}`;
}

export function runtimeText(f: DraftFilters): string {
  const { minMinutes: min, maxMinutes: max } = f;
  if (min === null) return max === null ? "Any" : `Up to ${max}`;
  return max === null ? `${min} or more` : `${min} to ${max}`;
}

export const onlyText = (f: DraftFilters): string =>
  f.only === null ? "Any" : f.only === "films" ? "Only films" : "Only shows";
