// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  copyRecipe,
  recipeOf,
  testCatalog,
} from "../../../testing/catalogFixtures";
import {
  QUALIFYING_ITEMS,
  libraryOf,
  nextDayStart,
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
import {
  LineupEdits,
  setNumberEdit,
  switchOffEdit,
  switchOnEdit,
  type LineupEdit,
} from "../lineupEdits";
import type { Recipe, StarterCatalogView } from "../recipe";
import type { Theme } from "../theme";

// Ported from LineupPlannerPropertyTest.kt: the planner over 500 seeded histories: a first plan, then refreshes with
// changing fills, user changes in between (hiding, renumbering, editing a starter, making it custom, a channel that
// could not be read) and sometimes a newer catalog that drops a recipe and adds others, possibly at a dropped recipe's
// number. Every result must be the same for the same inputs, keep every channel's number, keep the switched-on count
// within the cap (a ranked catalog) or the planner's own picks within `PLANNER_PICKS` (a catalog that selects by
// identity), never switch on an opt-in recipe, never change a hidden or switched-on channel's state, never touch
// an edited, custom or unusable channel, and leave a newer catalog waiting while collections are not synced.

const CASES = 500;
const ROUNDS = 4;
const BIG_PERCENT = 8;
const PERCENT = 100;
const PIN_PERCENT = 4;

// Numbers recipes may take: every band except the leftovers numbers.
const numbers: readonly number[] = Array.from(
  { length: 598 },
  (_, i) => i + 1,
).filter((n) => n !== 33 && n !== 199);

// How many edited, custom or unusable channels were compared across a plan.
let untouchedChecks = 0;

// How many switch-ons and renumbers the generated viewer made.
let pinsMade = 0;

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

// A catalog that selects by identity holds only themed recipes, as a shipped one must.
function catalogFrom(
  recipes: readonly Recipe[],
  version: number,
  selecting: boolean,
): StarterCatalogView {
  if (!selecting) return testCatalog(recipes, { version });
  const theme: Theme = {
    anchors: [],
    themeStudios: [],
    format: null,
    animeOnly: false,
  };
  const themed = recipes.map((r) =>
    copyRecipe(r, { ordering: "curated", theme }),
  );
  return testCatalog(themed, { version, selectsByIdentity: true });
}

function catalogOf(gen: SeededGen, selecting: boolean): StarterCatalogView {
  // A few catalogs are big enough to reach the cap; the rest are small, so the test stays quick.
  const count = gen.chance(BIG_PERCENT)
    ? gen.nextIntIn(55, 65)
    : gen.nextIntIn(3, 12);
  const picked = shuffledBy(numbers, gen).slice(0, count);
  const recipes: Recipe[] = [];
  picked.forEach((n, i) => {
    recipes.push(recipeOf(`k${i}`, n, { optIn: gen.chance(5) }));
  });
  return catalogFrom(recipes, 1, selecting);
}

function newerCatalog(
  gen: SeededGen,
  catalog: StarterCatalogView,
  selecting: boolean,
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
  return catalogFrom([...kept, ...added], version, selecting);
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

// The viewer's own edits, through the real edit code, so `chosenByViewer` pins occur: a switch-on of a shelved or hidden
// starter (an opt-in one, confirmed, now and then), a switch-off and a renumber. A refused edit changes nothing.
// The edit the viewer makes to `channel`, if any: an unedited starter is switched on (shelved or hidden), off or
// renumbered, now and then.
function viewerEditOf(
  gen: SeededGen,
  channel: LineupChannel,
  taken: Set<number>,
): LineupEdit | null {
  const source = channel.source;
  const off = channel.state === "shelf" || channel.state === "userHidden";
  if (source.kind !== "starter" || source.edited) return null;
  if (off && gen.chance(PIN_PERCENT)) {
    return switchOnEdit(channel.id, gen.chance(PERCENT / 2));
  }
  if (channel.state === "on" && gen.chance(PIN_PERCENT / 2)) {
    return switchOffEdit(channel.id);
  }
  if (channel.state === "on" && gen.chance(PIN_PERCENT)) {
    let number = 700;
    while (taken.has(number)) number++;
    taken.add(number);
    return setNumberEdit(channel.id, number);
  }
  return null;
}

function viewerEdits(
  gen: SeededGen,
  lineup: Lineup,
  catalog: StarterCatalogView,
  now: bigint,
): Lineup {
  let edited = lineup;
  const boundary = nextDayStart(now, lineup.utcOffsetMinutes);
  const taken = new Set<number>();
  for (const c of lineup.channels) {
    if (c.defaultNumber !== null) taken.add(c.defaultNumber);
    if (c.numberOverride !== null) taken.add(c.numberOverride);
  }
  for (const channel of lineup.channels) {
    const edit = viewerEditOf(gen, channel, taken);
    if (edit === null) continue;
    const outcome = LineupEdits.apply(edited, edit, now, boundary, catalog);
    if (outcome.kind === "applied") {
      edited = outcome.lineup;
      pinsMade++;
    }
  }
  return edited;
}

function userChanges(
  gen: SeededGen,
  lineup: Lineup,
  catalog: StarterCatalogView,
  now: bigint,
): Lineup {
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
    const source = sourceChange(gen, placed.source);
    // A channel that is no longer a starter has no day to leave on and no shelf reason (`Lineup` holds it to that); a
    // selecting planner sets both on a starter, so the user's change clears them.
    return source.kind === "starter"
      ? createLineupChannel({ ...placed, source })
      : createLineupChannel({
          ...placed,
          source,
          leavesAtMs: null,
          shelfReason: null,
        });
  });
  return viewerEdits(
    gen,
    createLineup({ ...lineup, channels: changed }),
    catalog,
    now,
  );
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

function optInIds(catalog: StarterCatalogView): Set<string> {
  return new Set(
    catalog.recipes
      .filter((r) => r.optIn)
      .map((r) => LineupIds.starter(r.key).value),
  );
}

// The room is the planner's own and never reduced by a switch-on: when a free starter that qualified is on the shelf for
// want of room (belowCap), the room is full: the free picks and the pins the viewer touched, which are the only ones that
// can sit inside the top, reach it. A viewer's added starter takes no seat.
function checkRoomIsFull(
  lineup: Lineup,
  catalog: StarterCatalogView,
  free: number,
): void {
  const missed = lineup.channels.some(
    (c) =>
      c.source.kind === "starter" &&
      !c.source.edited &&
      c.state === "shelf" &&
      channelNumber(c) !== null &&
      c.viewerChoice === "none" &&
      c.shelfReason === "belowCap",
  );
  if (!missed) return;
  const optIn = optInIds(catalog);
  const touched = lineup.channels.filter(
    (c) =>
      c.source.kind === "starter" &&
      !c.source.edited &&
      c.state === "on" &&
      c.viewerChoice === "touched" &&
      !optIn.has(c.id.value),
  ).length;
  // `a free starter missed a room of ${free}+${touched}`
  expect(free + touched).toBeGreaterThanOrEqual(LineupDefaults.PLANNER_PICKS);
  // With no touched pin, nothing but the planner's own picks can fill the room, so it is full exactly: no added starter
  // (never ranked) has taken a seat, however many there are.
  if (touched === 0) {
    // an addition took a seat
    expect(free).toBe(LineupDefaults.PLANNER_PICKS);
  }
}

function checkAlways(
  lineup: Lineup,
  catalog: StarterCatalogView,
  selecting: boolean,
): void {
  const on = lineup.channels.filter((c) => c.state === "on");
  if (selecting) {
    // The seat rule: the planner's free picks plus the pinned starters inside the top are at most PLANNER_PICKS. Which
    // pins are inside the top is not visible here, so the free picks (untouched, not chosen by the viewer, not leaving)
    // are held to the bound, which the in-top pins only tighten. Custom and edited channels and the pins outside the
    // top sit on top and are not counted.
    const free = on.filter(
      (c) =>
        c.source.kind === "starter" &&
        !c.source.edited &&
        !c.chosenByViewer &&
        c.leavesAtMs === null,
    ).length;
    // `the planner's free picks: ${free}`
    expect(free).toBeLessThanOrEqual(LineupDefaults.PLANNER_PICKS);
    checkRoomIsFull(lineup, catalog, free);
    // Every pin stays on, and never leaves.
    for (const pin of lineup.channels) {
      if (
        pin.chosenByViewer &&
        pin.source.kind === "starter" &&
        pin.state === "on" &&
        !pin.source.edited
      ) {
        // `${pin.id} pinned yet leaving`
        expect(pin.leavesAtMs).toBeNull();
      }
    }
  } else {
    // The viewer's switch-ons may go past the cap (they are never refused); the ranked planner's own may not.
    const own = on.filter((c) => !c.chosenByViewer).length;
    // `on: ${own}`
    expect(own).toBeLessThanOrEqual(LineupDefaults.CAP);
  }
  const optIn = new Set(
    catalog.recipes
      .filter((r) => r.optIn)
      .map((r) => LineupIds.starter(r.key).value),
  );
  // "the planner switched an opt-in recipe on"
  expect(
    on.filter((c) => optIn.has(c.id.value) && !c.chosenByViewer).length,
  ).toBe(0);
  const nums = lineup.channels
    .map((c) => channelNumber(c))
    .filter((n): n is number => n !== null);
  // "numbers unique"
  expect(new Set(nums).size).toBe(nums.length);
  // "an unfinalised lineup has nothing on"
  if (!lineup.finalised) expect(on.length).toBe(0);
}

// An on channel keeps its time; the planner's unpick stamps the plan's time, so it is never mistaken for the viewer's
// switch-off of a pick that waits (a time ahead).
function checkTime(
  old: LineupChannel,
  now: LineupChannel,
  backOnShelf: boolean,
  selectingAt: bigint | null,
): void {
  if (backOnShelf) {
    // `${old.id} unpicked`
    expect(now.onSinceMs).toBe(selectingAt);
  } else if (old.state === "on") {
    // `${old.id} added`
    expect(now.onSinceMs).toBe(old.onSinceMs);
  }
}

function check(
  before: Lineup,
  after: Lineup,
  collectionsSynced: boolean,
  selectingAt: bigint | null,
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
    // A selecting planner puts a starter that never aired (chosen for a boundary still ahead, `onSinceMs`) back on the shelf
    // when a later plan no longer picks it; any other channel keeps its state.
    // Only an untouched, unedited starter the viewer never chose can be unpicked this way.
    const untouchedStarter =
      old.source.kind === "starter" &&
      !old.source.edited &&
      !old.chosenByViewer;
    const neverAired =
      selectingAt !== null &&
      untouchedStarter &&
      old.state === "on" &&
      old.onSinceMs > selectingAt;
    const backOnShelf = neverAired && now.state === "shelf";
    // `${old.id} state`
    if (old.state !== "shelf" && !backOnShelf) {
      expect(now.state).toBe(old.state);
    }
    checkTime(old, now, backOnShelf, selectingAt);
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
    let selectingCases = 0;
    forAllCases("lineup", 0x4c494e45n, CASES, (gen) => {
      // Half the histories run a catalog that selects by identity (the seat rule), half a ranked one (old rule).
      const selecting = gen.chance(50);
      if (selecting) selectingCases++;
      let current: StarterCatalogView = catalogOf(gen, selecting);
      let lineup: Lineup | null = null;
      for (let round = 0; round < ROUNDS; round++) {
        if (round > 0 && gen.chance(30)) {
          current = newerCatalog(gen, current, selecting);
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
          check(
            lineup,
            next,
            snapshot.collectionsSynced,
            selecting ? now : null,
          );
          const waits =
            lineup.finalised &&
            !snapshot.collectionsSynced &&
            current.version > lineup.catalogVersion;
          if (waits) deferredCatalogs++;
        }
        checkAlways(next, current, selecting);
        if (
          next.channels.filter((c) => c.state === "on").length ===
          LineupDefaults.CAP
        ) {
          capped++;
        }
        lineup = userChanges(gen, next, current, now);
      }
      if (lineup?.finalised === true) finalisedCases++;
    });
    // The generators must reach every path, or the checks prove little about them.
    // `histories on a selecting catalog: ${selectingCases}`
    expect(selectingCases).toBeGreaterThan(200);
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
    // `viewer pins made through the edits: ${pinsMade}`
    expect(pinsMade).toBeGreaterThan(300);
  }, 300_000);
});
