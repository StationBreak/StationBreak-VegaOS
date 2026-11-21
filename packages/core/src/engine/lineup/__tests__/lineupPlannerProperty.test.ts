// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { recipeOf, testCatalog } from "../../../testing/catalogFixtures";
import {
  QUALIFYING_ITEMS,
  libraryOf,
  planOf,
} from "../../../testing/plannerFixtures";
import { forAllCases, type SeededGen } from "../../../testing/seededGen";
import {
  channelNumber,
  createLineup,
  createLineupChannel,
  customSource,
  LineupIds,
  starterSource,
  unusableSource,
  type ChannelSource,
  type Lineup,
  type LineupChannel,
} from "../lineup";
import { LineupDefaults } from "../lineupDefaults";
import type { Recipe, StarterCatalogView } from "../recipe";

// Ported from LineupPlannerPropertyTest.kt: the planner over 500 seeded histories: a first plan, then refreshes with
// changing fills, user changes in between (hiding, renumbering, editing a starter, making it custom, a channel that
// could not be read) and sometimes a newer catalog that drops a recipe and adds others, possibly at a dropped recipe's
// number. Every result must be the same for the same inputs, keep every channel's number, keep the switched-on count
// within the cap, never switch on an opt-in recipe, never change a hidden or switched-on channel's state, never touch
// an edited, custom or unusable channel, and leave a newer catalog waiting while collections are not synced.

const CASES = 500;
const ROUNDS = 4;
const BIG_PERCENT = 8;
const PERCENT = 100;

// Numbers recipes may take: every band except the leftovers numbers.
const numbers: readonly number[] = Array.from(
  { length: 598 },
  (_, i) => i + 1,
).filter((n) => n !== 33 && n !== 199);

// How many edited, custom or unusable channels were compared across a plan.
let untouchedChecks = 0;

// Kotlin's `List.shuffledBy` of the test: Fisher-Yates from the last index down to the first, drawing `nextInt(i + 1)`
// at each, the first included.
function shuffledBy<T>(list: readonly T[], gen: SeededGen): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i >= 0; i--) {
    const j = gen.nextInt(i + 1);
    const t = copy[i] as T;
    copy[i] = copy[j] as T;
    copy[j] = t;
  }
  return copy;
}

function catalogOf(gen: SeededGen): StarterCatalogView {
  // A few catalogs are big enough to reach the cap; the rest are small, so the test stays quick.
  const count = gen.chance(BIG_PERCENT)
    ? gen.nextIntIn(55, 65)
    : gen.nextIntIn(3, 12);
  const picked = shuffledBy(numbers, gen).slice(0, count);
  const recipes: Recipe[] = [];
  picked.forEach((n, i) => {
    recipes.push(recipeOf(`k${i}`, n, { optIn: gen.chance(5) }));
  });
  return testCatalog(recipes);
}

function newerCatalog(
  gen: SeededGen,
  catalog: StarterCatalogView,
): StarterCatalogView {
  const version = catalog.version + 1;
  const kept = catalog.recipes.filter(
    () => catalog.recipes.length < 2 || !gen.chance(10),
  );
  const keptNumbers = new Set(kept.map((r) => r.number));
  // A dropped recipe's number is still held by its channel (now custom), so a new recipe there must not collide.
  const dropped = catalog.recipes
    .map((r) => r.number)
    .filter((n) => !keptNumbers.has(n));
  const made: Recipe[] = [];
  const count = gen.nextIntIn(0, 2);
  for (let i = 0; i < count; i++) {
    const number =
      dropped.length > 0 && gen.chance(50)
        ? gen.pick(dropped)
        : gen.pick(numbers);
    made.push(recipeOf(`v${version}n${i}`, number));
  }
  const seen = new Set<number>();
  const added = made
    .filter((r) => {
      if (seen.has(r.number)) return false;
      seen.add(r.number);
      return true;
    })
    .filter((r) => !keptNumbers.has(r.number));
  return testCatalog([...kept, ...added], { version });
}

function fillsOf(
  gen: SeededGen,
  catalog: StarterCatalogView,
): Map<string, number> {
  // Big catalogs fill well, so most of them pass the cap.
  const fills = catalog.recipes.length > LineupDefaults.CAP ? 90 : 70;
  const out = new Map<string, number>();
  for (const r of catalog.recipes) {
    out.set(
      r.key,
      gen.chance(fills)
        ? gen.nextIntIn(QUALIFYING_ITEMS, QUALIFYING_ITEMS + 6)
        : gen.nextIntIn(0, 23),
    );
  }
  return out;
}

// Sometimes the user edits a starter or makes it their own, and sometimes a stored channel could not be read.
function sourceChange(gen: SeededGen, source: ChannelSource): ChannelSource {
  if (source.kind !== "starter") return source;
  const roll = gen.nextInt(PERCENT);
  if (roll < 4) {
    return starterSource({
      ...source,
      edited: true,
      rules: { ...source.rules, name: "Edited" },
    });
  }
  if (roll < 6) return customSource(source.rules);
  if (roll < 8) {
    return unusableSource(`{"unreadable":${gen.nextInt(PERCENT)}}`);
  }
  return source;
}

function userChanges(gen: SeededGen, lineup: Lineup): Lineup {
  if (!lineup.finalised) return lineup;
  const taken = new Set<number>();
  for (const c of lineup.channels) {
    if (c.defaultNumber !== null) taken.add(c.defaultNumber);
    if (c.numberOverride !== null) taken.add(c.numberOverride);
  }
  const free: number[] = [];
  for (let n = 600; n <= 899; n++) if (!taken.has(n)) free.push(n);
  let freeAt = 0;
  const changed = lineup.channels.map((channel): LineupChannel => {
    let placed: LineupChannel;
    if (gen.chance(5)) {
      placed = createLineupChannel({ ...channel, state: "userHidden" });
    } else if (gen.chance(5) && channelNumber(channel) !== null) {
      const next = free[freeAt++];
      if (next === undefined) throw new Error("Iterator has no next element");
      placed = createLineupChannel({ ...channel, numberOverride: next });
    } else {
      placed = channel;
    }
    return createLineupChannel({
      ...placed,
      source: sourceChange(gen, placed.source),
    });
  });
  return createLineup({ ...lineup, channels: changed });
}

// A source the planner must never change: an edited starter (it may only be frozen as custom when its recipe leaves the
// catalog), a custom channel or an unreadable one. Nor does such a channel switch on by itself.
function checkUntouched(old: LineupChannel, now: LineupChannel): void {
  const source = old.source;
  const frozen = source.kind === "custom" || source.kind === "unusable";
  const editedSource =
    source.kind === "starter" && source.edited ? source : null;
  if (!frozen && editedSource === null) return;
  untouchedChecks++;
  // `${old.id} state of an edited, custom or unusable channel`
  expect(now.state).toBe(old.state);
  if (editedSource !== null && now.source.kind === "custom") {
    // `${old.id} frozen`
    expect(now.source).toEqual(customSource(editedSource.rules));
  } else {
    // `${old.id} source`
    expect(now.source).toEqual(source);
  }
}

function checkAlways(lineup: Lineup, catalog: StarterCatalogView): void {
  const on = lineup.channels.filter((c) => c.state === "on");
  // `on: ${on.size}`
  expect(on.length).toBeLessThanOrEqual(LineupDefaults.CAP);
  const optIn = new Set(
    catalog.recipes
      .filter((r) => r.optIn)
      .map((r) => LineupIds.starter(r.key).value),
  );
  // "an opt-in recipe is on"
  expect(on.filter((c) => optIn.has(c.id.value)).length).toBe(0);
  const nums = lineup.channels
    .map((c) => channelNumber(c))
    .filter((n): n is number => n !== null);
  // "numbers unique"
  expect(new Set(nums).size).toBe(nums.length);
  // "an unfinalised lineup has nothing on"
  if (!lineup.finalised) expect(on.length).toBe(0);
}

function check(
  before: Lineup,
  after: Lineup,
  collectionsSynced: boolean,
): void {
  if (!before.finalised) return;
  expect(after.utcOffsetMinutes).toBe(before.utcOffsetMinutes);
  // "catalog version lowered"
  expect(after.catalogVersion).toBeGreaterThanOrEqual(before.catalogVersion);
  // "a newer catalog waits"
  if (!collectionsSynced) {
    expect(after.catalogVersion).toBe(before.catalogVersion);
  }
  const afterById = new Map(
    after.channels.map((c) => [c.id.value, c] as const),
  );
  for (const old of before.channels) {
    const now = afterById.get(old.id.value);
    if (now === undefined) throw new Error(`${old.id.value} dropped`);
    // `${old.id} default number`
    expect(now.defaultNumber).toBe(old.defaultNumber);
    // `${old.id} number`
    expect(channelNumber(now)).toBe(channelNumber(old));
    // `${old.id} state`
    if (old.state !== "shelf") expect(now.state).toBe(old.state);
    // `${old.id} added`
    if (old.state === "on") expect(now.onSinceMs).toBe(old.onSinceMs);
    // Without a full collection pass nothing is resolved again, except a starter that is switched on.
    const switchedOn = old.state === "shelf" && now.state === "on";
    // `${old.id} unsynced source`
    if (!collectionsSynced && !switchedOn) {
      expect(now.source).toEqual(old.source);
    }
    checkUntouched(old, now);
  }
}

describe("LineupPlanner property", () => {
  it("thePlannerKeepsItsPromisesOverRefreshes", () => {
    let capped = 0;
    let finalisedCases = 0;
    let newerCatalogs = 0;
    let deferredCatalogs = 0;
    forAllCases("lineup", 0x4c494e45n, CASES, (gen) => {
      let current: StarterCatalogView = catalogOf(gen);
      let lineup: Lineup | null = null;
      for (let round = 0; round < ROUNDS; round++) {
        if (round > 0 && gen.chance(30)) {
          current = newerCatalog(gen, current);
          newerCatalogs++;
        }
        // A kid recipe fills only with items made for children, so its items carry the Kids genre.
        const kidKeys = new Set(
          current.recipes.filter((r) => r.band === "kids").map((r) => r.key),
        );
        const fills = fillsOf(gen, current);
        const synced = gen.chance(70);
        const snapshot = libraryOf(fills, {
          collectionsSynced: synced,
          alsoKids: kidKeys,
        });
        const now = BigInt(round) * 1_000n;
        const offset = gen.nextIntIn(-48, 56) * 15;
        const next = planOf(lineup, snapshot, current, {
          nowMs: now,
          offset,
        });
        // Planning twice doubles the cost, so determinism is checked in half the rounds.
        if (gen.chance(50)) {
          // "same inputs"
          expect(
            planOf(lineup, snapshot, current, { nowMs: now, offset }),
          ).toEqual(next);
        }
        if (lineup !== null) {
          check(lineup, next, snapshot.collectionsSynced);
          const waits =
            lineup.finalised &&
            !snapshot.collectionsSynced &&
            current.version > lineup.catalogVersion;
          if (waits) deferredCatalogs++;
        }
        checkAlways(next, current);
        if (
          next.channels.filter((c) => c.state === "on").length ===
          LineupDefaults.CAP
        ) {
          capped++;
        }
        lineup = userChanges(gen, next);
      }
      if (lineup?.finalised === true) finalisedCases++;
    });
    // The generators must reach every path, or the checks prove little about them.
    // `plans that reached the cap: ${capped}`
    expect(capped).toBeGreaterThan(40);
    // `finalised cases: ${finalisedCases}`
    expect(finalisedCases).toBeGreaterThan(200);
    // `newer catalogs: ${newerCatalogs}`
    expect(newerCatalogs).toBeGreaterThan(200);
    // `newer catalogs that waited for collections: ${deferredCatalogs}`
    expect(deferredCatalogs).toBeGreaterThan(30);
    // `edited, custom or unusable channels checked: ${untouchedChecks}`
    expect(untouchedChecks).toBeGreaterThan(300);
  }, 300_000);
});
