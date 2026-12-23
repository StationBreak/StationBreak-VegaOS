// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The value rows of the builder's Only include page (Fire `BuilderChoices`): each turn takes the next choice, and past
// the last is "Any" again.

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

// -1 is "Any"; a stored value the list does not have turns from there.
const after = <T>(list: readonly T[], at: number): T | undefined =>
  list[at + 1];

export function yearsTurned(f: DraftFilters): DraftFilters {
  const next = after(
    YEARS,
    YEARS.findIndex(([a, b]) => a === f.yearFrom && b === f.yearTo),
  );
  return { ...f, yearFrom: next?.[0] ?? null, yearTo: next?.[1] ?? null };
}

export function runtimeTurned(f: DraftFilters): DraftFilters {
  const next = after(
    RUNTIMES,
    RUNTIMES.findIndex(([a, b]) => a === f.minMinutes && b === f.maxMinutes),
  );
  return { ...f, minMinutes: next?.[0] ?? null, maxMinutes: next?.[1] ?? null };
}

export function onlyTurned(f: DraftFilters): DraftFilters {
  const next = after(ONLY, f.only === null ? -1 : ONLY.indexOf(f.only));
  return { ...f, only: next ?? null };
}

/** The ladder's tiers, lowest first, then no ceiling for a grown-up channel; a family channel always keeps one. */
export function ratingTurned(
  f: DraftFilters,
  tier: FamilyTier | null,
): DraftFilters {
  const tiers = ratingCeilings(tier);
  const at = ratingTier(f.maxRating, tier) ?? tiers.length;
  const last = tier === null ? tiers.length : tiers.length - 1;
  return { ...f, maxRating: tiers[at + 1 > last ? 0 : at + 1] ?? null };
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

/** What the sheet's row says is in force. */
export function narrowText(f: DraftFilters): string {
  // Too many genres for the row are counted, as too many sources are.
  const genres = f.genres.join(", ");
  const parts = [
    ...(genres === ""
      ? []
      : [
          genres.length > 60
            ? f.genres.length === 1
              ? "1 genre"
              : `${f.genres.length} genres`
            : genres,
        ]),
    ...(yearsText(f) === "Any" ? [] : [yearsText(f)]),
    ...(runtimeText(f) === "Any" ? [] : [`${runtimeText(f)} minutes`]),
    ...(f.only === null ? [] : [onlyText(f)]),
    ...(f.maxRating === null ? [] : [`up to ${f.maxRating}`]),
  ];
  return parts.join(", ");
}
