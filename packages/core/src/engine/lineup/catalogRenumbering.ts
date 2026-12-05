// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  copyLineupChannel,
  channelNumber,
  LineupIds,
  type LineupChannel,
} from "./lineup";
import {
  BAND_NUMBERS,
  bandOf,
  type Band,
  type Recipe,
  type StarterCatalogView,
} from "./recipe";
import { StarterCatalog } from "./starterCatalog";

// Ported from CatalogRenumbering.kt (issue #222, the "8b" step of #94). The reference commit is the pinned one, recorded once
// in the repo's `REFERENCE_COMMIT` (94c4c413 when this was ported); the Kotlin test names are kept in
// `__tests__/catalogRenumbering.test.ts` as the contract.
//
// THRESHOLDS: the three catalog versions (`YOUNG_BANDS_VERSION`, `SEASONAL_VERSION`, `ODDLY_FUNNY_VERSION`) and the Oddly
// Funny key are read from the shipped `StarterCatalog`, while the catalog the numbers come from is the one passed in. That
// is deliberate and as in the reference (`StarterCatalog.YOUNG_BANDS_VERSION` in the Kotlin): a test catalog is compared
// against the shipped moves.
//
// PORT DIVERGENCES (none in what is computed): (1) `copyLineupChannel` stands for Kotlin's `copy`, so every channel
// rebuilt here is checked again by the lineup invariants; (2) the band's numbers are an array (`bandNumbers`), not a Kotlin
// range; (3) the planner-level tests (a real `LineupPlanner.plan` over the move) and the boundary and idempotence tests are
// the port's own. The `moving.length === 0 && oldKids.length === 0` shortcut is the reference's too. What a
// custom channel left at 34 to 99 airs is its own ceiling, held by the band floors: see "kid channel versus kid ceiling" in
// `channelDays.ts`.
// Channel ids are never changed by it (the planner computes its keepers from the channels before it runs).
//
// Moves an installed lineup to the numbers of a newer catalog (catalog 8, the young bands, #1002; catalog 12, the two holiday
// channels into the seasonal band, #592; catalog 13, Oddly Funny into General, #1000). Until then a number never changed, so
// a stored channel kept the default it was made with; the owner waived that, pre-release (see `starterCatalog.ts`). It runs
// on a refresh that takes a newer catalog, before anything is added.
//
// Every starter or leftovers channel whose stored default differs from the catalog's takes the catalog's number, unless a
// channel that is not moving holds it (a viewer's number, a custom channel): then it takes the first number free in its own
// band, or none (it goes to the shelf, as the planner does for a taken default). Nothing ends up on a number another channel
// holds. A viewer's own number (the override) stays; one equal to the new default becomes the default.
//
// At catalog 12 only the seasonal recipes move, at catalog 13 only Oddly Funny, and by the same rules (a viewer's own number
// stays). The young-bands move happens only for a lineup from before `YOUNG_BANDS_VERSION` taking a catalog from it on: a
// stored default can differ from the catalog's for another reason (a number a viewer's channel held when it was made), which
// stays. From a catalog before that version, a custom channel numbered 34 to 99 was a kid channel (the Kids band was 1 to
// 99). The Kids band is 1 to 33 now, and a kid channel is known by its number, so such a channel moves to the first free
// number in 1 to 33. If that band is full it stays where it is, and its number stays reserved so no starter takes it (known
// limit: the engine knows a kid channel by its number, so it then reads as a grown-up custom channel; see "kid channel versus
// kid ceiling" in `channelDays.ts`).
//
// Nothing here persists anything: the port stores no lineup yet (#232), and creates no custom channel (#90).

type Moving = readonly [LineupChannel, number, Band];

const bandNumbers = (band: Band): number[] => {
  const { first, last } = BAND_NUMBERS[band];
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
};

/** `channels` on the numbers of `catalog`, for a lineup stored at catalog version `fromVersion`. */
export function applyCatalogRenumbering(
  channels: readonly LineupChannel[],
  fromVersion: number,
  catalog: StarterCatalogView,
): readonly LineupChannel[] {
  const moving = movingAt(channels, fromVersion, catalog);
  const oldKids = atTheMove(fromVersion, catalog)
    ? oldKidCustoms(channels)
    : [];
  return moving.length === 0 && oldKids.length === 0
    ? channels
    : renumbered(channels, catalog, moving, oldKids);
}

/**
 * The IDs (texts) of the starter and leftovers channels `applyCatalogRenumbering` would renumber for `catalog` from
 * `fromVersion` (#1115): the ones a refresh that waits for the catalog (for a full collection pass) leaves on their old
 * numbers. The floor work (`FloorMigration`) leaves them alone until then, so a number it picks cannot outlast the catalog's.
 * At the move to catalog 8 the old kids custom channels are listed too (see below).
 */
export function pendingRenumbering(
  channels: readonly LineupChannel[],
  fromVersion: number,
  catalog: StarterCatalogView,
): Set<string> {
  const pending = new Set(
    movingAt(channels, fromVersion, catalog).map(([c]) => c.id.value),
  );
  // The old kids custom channels (a custom at 34 to 99 of a lineup from before catalog 8) move into the Kids band at the same
  // time, so they wait as well. Without this the floor work moved one with no ceiling to 600 while the catalog waited, and the
  // renumbering (which looks at 34 to 99 only) never found it again: a child's channel left uncapped for good. A deviation from
  // Fire, which has the same gap (`CatalogRenumbering.pending` lists only the moving starters), and stricter than it.
  if (atTheMove(fromVersion, catalog)) {
    for (const c of oldKidCustoms(channels)) pending.add(c.id.value);
  }
  return pending;
}

// Only the moves to catalog 8, 12 and 13 renumber. A stored default can differ from the catalog's for another reason (a number
// a viewer's channel held when it was chosen), and that stays.
function atTheMove(fromVersion: number, catalog: StarterCatalogView): boolean {
  const first = StarterCatalog.YOUNG_BANDS_VERSION;
  return fromVersion < first && catalog.version >= first;
}

function movingAt(
  channels: readonly LineupChannel[],
  fromVersion: number,
  catalog: StarterCatalogView,
): readonly Moving[] {
  // Catalog 12 moves the two holiday channels into the seasonal band: only the seasonal recipes move then.
  const seasonal = StarterCatalog.SEASONAL_VERSION;
  const atSeasonal = fromVersion < seasonal && catalog.version >= seasonal;
  // Catalog 13 moves Oddly Funny from Premium to General.
  const oddly = StarterCatalog.ODDLY_FUNNY_VERSION;
  const atOddlyFunny = fromVersion < oddly && catalog.version >= oddly;
  if (atTheMove(fromVersion, catalog)) {
    return movingChannels(channels, catalog, true, () => true);
  }
  if (atSeasonal || atOddlyFunny) {
    return movingChannels(
      channels,
      catalog,
      false,
      (recipe) =>
        (atSeasonal && recipe.band === "seasonal") ||
        (atOddlyFunny && recipe.key === StarterCatalog.ODDLY_FUNNY_KEY),
    );
  }
  return [];
}

function renumbered(
  channels: readonly LineupChannel[],
  catalog: StarterCatalogView,
  moving: readonly Moving[],
  oldKids: readonly LineupChannel[],
): LineupChannel[] {
  const held = heldNumbers(
    channels,
    new Set(moving.map(([c]) => c.id.value)),
    new Set(oldKids.map((c) => c.id.value)),
  );
  const reserved = new Set<number>([
    ...catalog.recipes.map((r) => r.number),
    ...catalog.leftovers.map((l) => l.number),
    ...catalog.retiredNumbers,
  ]);
  const result = new Map<string, LineupChannel>();
  // Old kid customs first: one that cannot move keeps its number, which no starter may then take.
  for (const channel of oldKids) {
    const number = firstFree(bandNumbers("kids"), held, reserved);
    if (number === null) {
      for (const n of [channel.defaultNumber, channel.numberOverride]) {
        if (n !== null) held.add(n);
      }
    } else {
      held.add(number);
      result.set(channel.id.value, renumberedCustom(channel, number));
    }
  }
  for (const [channel, target, band] of moving) {
    // A viewer's own number is not a clash with the channel's own new default.
    const free = !held.has(target) || target === channel.numberOverride;
    const number = free ? target : firstFree(bandNumbers(band), held, reserved);
    if (number !== null) held.add(number);
    result.set(channel.id.value, withDefault(channel, number));
  }
  return channels.map((c) => result.get(c.id.value) ?? c);
}

// The numbers nothing may take: those of channels that stay, and a moving starter's own (viewer's) number.
function heldNumbers(
  channels: readonly LineupChannel[],
  starters: ReadonlySet<string>,
  customs: ReadonlySet<string>,
): Set<number> {
  const held = new Set<number>();
  for (const c of channels) {
    if (customs.has(c.id.value)) continue;
    if (starters.has(c.id.value)) {
      if (c.numberOverride !== null) held.add(c.numberOverride);
    } else {
      if (c.defaultNumber !== null) held.add(c.defaultNumber);
      if (c.numberOverride !== null) held.add(c.numberOverride);
    }
  }
  return held;
}

// The channels whose stored default is not the catalog's, with the catalog's number and the band to look in.
function movingChannels(
  channels: readonly LineupChannel[],
  catalog: StarterCatalogView,
  withLeftovers: boolean,
  moves: (recipe: Recipe) => boolean,
): Moving[] {
  const byId = new Map<string, LineupChannel>(
    channels.map((c) => [c.id.value, c]),
  );
  const wanted: Moving[] = [];
  for (const recipe of catalog.recipes.filter(moves)) {
    const channel = byId.get(LineupIds.starter(recipe.key).value);
    if (channel === undefined) continue;
    if (channel.source.kind === "starter" && differs(channel, recipe.number)) {
      wanted.push([channel, recipe.number, recipe.band]);
    }
  }
  // No leftovers channel moves at catalog 12 or 13, only at the young-bands move (which takes every recipe).
  for (const recipe of withLeftovers ? catalog.leftovers : []) {
    const channel = byId.get(LineupIds.leftovers(recipe.key).value);
    if (channel === undefined) continue;
    const band = bandOf(recipe.number);
    if (
      channel.source.kind === "leftovers" &&
      band !== null &&
      differs(channel, recipe.number)
    ) {
      wanted.push([channel, recipe.number, band]);
    }
  }
  return wanted;
}

const differs = (channel: LineupChannel, number: number): boolean =>
  channel.defaultNumber !== null && channel.defaultNumber !== number;

function oldKidCustoms(channels: readonly LineupChannel[]): LineupChannel[] {
  const low = BAND_NUMBERS.family.first;
  const high = BAND_NUMBERS.teen.last;
  return channels.filter((c) => {
    const number = channelNumber(c);
    return (
      c.source.kind === "custom" &&
      number !== null &&
      number >= low &&
      number <= high
    );
  });
}

function firstFree(
  range: readonly number[],
  held: ReadonlySet<number>,
  reserved: ReadonlySet<number>,
): number | null {
  return range.find((n) => !held.has(n) && !reserved.has(n)) ?? null;
}

function withDefault(
  channel: LineupChannel,
  number: number | null,
): LineupChannel {
  const override =
    channel.numberOverride !== null && channel.numberOverride !== number
      ? channel.numberOverride
      : null;
  const unnumbered =
    number === null && override === null && channel.state === "on";
  return copyLineupChannel(channel, {
    defaultNumber: number,
    numberOverride: override,
    state: unnumbered ? "shelf" : channel.state,
  });
}

// A custom channel's number is its override when it has one, else its default.
function renumberedCustom(
  channel: LineupChannel,
  number: number,
): LineupChannel {
  return channel.numberOverride !== null
    ? copyLineupChannel(channel, { numberOverride: number })
    : copyLineupChannel(channel, { defaultNumber: number });
}
