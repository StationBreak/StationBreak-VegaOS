// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId } from "../../../model/channelId";
import { NO_EXTRAS, type ChannelRules } from "../../../rules/types";
import { recipeOf } from "../../../testing/catalogFixtures";
import { idOf } from "../../../testing/snapshots";
import { POOL_GROWN_UP, POOL_KIDS_ONLY, POOL_OPEN } from "../../poolPolicy";
import {
  createLineup,
  createLineupChannel,
  customSource,
  leftoversSource,
  starterSource,
  type ChannelSource,
  type ChannelState,
  type LineupChannel,
} from "../lineup";
import { createLineupDay, lineupDayStartingAt } from "../lineupDay";
import { basePolicyOf, policyOfChannel, policyOfRecipe } from "../kidStatus";
import { StarterCatalog } from "../starterCatalog";

// Ported from KidStatusTest.kt: which pool policy a recipe or channel gets (ADR-0019, ADR-0020). The Kotlin `rulesOf`
// resolves a recipe with RecipeResolver, which is not ported yet; no test here reads the rules, which only fill a
// source, so `rulesOf` is a plain one-genre ChannelRules of the key (as in lineupDay.test.ts).

const SERVER = idOf(0x5e);
const USER = idOf(0x5f);
const kidKey = [...StarterCatalog.EVER_KID_SAFE_KEYS][0];

function channel(number: number | null, source: ChannelSource): LineupChannel {
  return createLineupChannel({
    id: channelId(`c-${number}`),
    defaultNumber: number,
    numberOverride: null,
    nameOverride: null,
    state: "on",
    source,
    onSinceMs: 0n,
  });
}

function starter(key: string, number: number, edited = false): LineupChannel {
  return channel(
    number,
    starterSource({ recipeKey: key, edited, rules: rulesOf(key) }),
  );
}

function rulesOf(key: string): ChannelRules {
  return {
    formatVersion: 1,
    name: null,
    seed: 0n,
    sources: [{ kind: "genre", name: key, extras: NO_EXTRAS }],
    exclusions: null,
    maxRating: null,
    ordering: null,
    timing: {
      blockLength: null,
      alignToGrid: null,
      epochHours: null,
      graceHours: null,
      gridMinutes: null,
      minRuntimeSeconds: null,
      broadcastDay: { utcOffsetMinutes: 0, start: null, extras: NO_EXTRAS },
      extras: NO_EXTRAS,
    },
    filler: null,
    filters: null,
    extras: NO_EXTRAS,
  };
}

function lineupOf(...channels: LineupChannel[]) {
  return createLineup({
    serverId: SERVER,
    userId: USER,
    catalogVersion: 1,
    utcOffsetMinutes: 0,
    finalised: true,
    channels,
  });
}

describe("KidStatus", () => {
  it("aKidRecipeIsKidsOnlyAndAnyOtherRecipeIsGrownUp", () => {
    expect(policyOfRecipe(recipeOf("tots", 10))).toBe(POOL_KIDS_ONLY);
    expect(policyOfRecipe(recipeOf("alpha", 110))).toBe(POOL_GROWN_UP);
  });

  it("aKidStarterIsKidsOnly", () => {
    expect(basePolicyOf(starter("tots", 10))).toBe(POOL_KIDS_ONLY);
    expect(basePolicyOf(starter(kidKey, 150))).toBe(POOL_KIDS_ONLY);
  });

  it("aGrownUpStarterIsGrownUpEditedOrNot", () => {
    expect(basePolicyOf(starter("alpha", 110))).toBe(POOL_GROWN_UP);
    expect(basePolicyOf(starter("alpha", 110, true))).toBe(POOL_GROWN_UP);
  });

  it("aCustomChannelIsOpenOutsideTheKidsBandAndKidsOnlyInsideIt", () => {
    const rules = rulesOf("alpha");
    expect(basePolicyOf(channel(150, customSource(rules)))).toBe(POOL_OPEN);
    expect(basePolicyOf(channel(20, customSource(rules)))).toBe(POOL_KIDS_ONLY);
  });

  it("theKidsLeftoversIsKidsOnlyAndTheGrownUpLeftoversIsGrownUp", () => {
    const kids = channel(
      99,
      leftoversSource({ recipeKey: "kids-odds-and-ends", maxRating: "PG" }),
    );
    const odds = channel(
      199,
      leftoversSource({ recipeKey: "odds-and-ends", maxRating: null }),
    );
    expect(basePolicyOf(kids)).toBe(POOL_KIDS_ONLY);
    expect(basePolicyOf(odds)).toBe(POOL_GROWN_UP);
  });

  it("theGrownUpLeftoversIsOpenUnlessAKidLeftoversIsOnInTheLineup", () => {
    const kids = channel(
      99,
      leftoversSource({ recipeKey: "kids-odds-and-ends", maxRating: "PG" }),
    );
    const odds = channel(
      199,
      leftoversSource({ recipeKey: "odds-and-ends", maxRating: null }),
    );
    const alpha = starter("alpha", 110);
    expect(policyOfChannel(odds, lineupOf(kids, odds))).toBe(POOL_GROWN_UP);
    expect(policyOfChannel(odds, lineupOf(odds))).toBe(POOL_OPEN);
    for (const state of ["shelf", "userHidden"] as ChannelState[]) {
      expect(
        policyOfChannel(
          odds,
          lineupOf(createLineupChannel({ ...kids, state }), odds),
        ),
      ).toBe(POOL_OPEN);
    }
    // Everything else is as without a lineup.
    expect(policyOfChannel(alpha, lineupOf(alpha, odds))).toBe(POOL_GROWN_UP);
    expect(policyOfChannel(kids, lineupOf(kids, odds))).toBe(POOL_KIDS_ONLY);
  });

  it("aKidLeftoversThatStartsAfterTheDayIsOffForThatDaysPolicy", () => {
    const today = createLineupDay(0n, 1_000n);
    const kids = channel(
      99,
      leftoversSource({ recipeKey: "kids-odds-and-ends", maxRating: "PG" }),
    );
    const odds = channel(
      199,
      leftoversSource({ recipeKey: "odds-and-ends", maxRating: null }),
    );
    const starting = createLineupChannel({ ...kids, onSinceMs: today.endMs });
    // Starting later: off today (open), on from its boundary; started: on.
    expect(policyOfChannel(odds, lineupOf(starting, odds), today)).toBe(
      POOL_OPEN,
    );
    const tomorrow = lineupDayStartingAt(today.endMs);
    expect(policyOfChannel(odds, lineupOf(starting, odds), tomorrow)).toBe(
      POOL_GROWN_UP,
    );
    expect(policyOfChannel(odds, lineupOf(kids, odds), today)).toBe(
      POOL_GROWN_UP,
    );
    // The channel's own and a starter's policy do not depend on the day; the day-less one still counts it as on.
    expect(policyOfChannel(starting, lineupOf(starting, odds), today)).toBe(
      POOL_KIDS_ONLY,
    );
    expect(policyOfChannel(odds, lineupOf(starting, odds))).toBe(POOL_GROWN_UP);
  });

  it("aLeftoversChannelCannotLeaveSoOnlyStartingTakesAKidLeftoversOffADay", () => {
    // `hasKidLeftoversOn` reads isOnAirOn (started and not left), but the lineup's invariant keeps `leavesAtMs` to
    // starters: a kid leftovers channel cannot have left, so there is no left case to hold.
    const kids = channel(
      99,
      leftoversSource({ recipeKey: "kids-odds-and-ends", maxRating: "PG" }),
    );
    expect(() => createLineupChannel({ ...kids, leavesAtMs: 1_000n })).toThrow(
      RangeError,
    );
  });

  it("aCustomChannelStaysOpen", () => {
    expect(basePolicyOf(channel(150, customSource(rulesOf("alpha"))))).toBe(
      POOL_OPEN,
    );
  });
});
