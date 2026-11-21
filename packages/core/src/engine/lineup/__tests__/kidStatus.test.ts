// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId } from "../../../model/channelId";
import type { ChannelRules } from "../../../rules/types";
import {
  NO_LIBRARY,
  NO_NAMES,
  SERVER,
  USER,
  recipeOf,
} from "../../../testing/catalogFixtures";
import { idOf, movie, snapshot } from "../../../testing/snapshots";
import { POOL_CUSTOM, POOL_GROWN_UP, POOL_KIDS_ONLY } from "../../poolPolicy";
import { leftoversPool } from "../leftovers";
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
import {
  basePolicyOf,
  isKidChannel,
  isKidRecipe,
  policyOfChannel,
  policyOfRecipe,
} from "../kidStatus";
import { RecipeResolver } from "../recipeResolver";
import { StarterCatalog } from "../starterCatalog";

// Ported from KidStatusTest.kt: which pool policy a recipe or channel gets (ADR-0019, ADR-0020).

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
  return RecipeResolver.resolve(
    recipeOf(key, 110),
    SERVER,
    0,
    NO_NAMES,
    NO_LIBRARY,
  );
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

  it("aCustomChannelIsCustomOutsideTheKidsBandAndKidsOnlyInsideIt", () => {
    const rules = rulesOf("alpha");
    expect(basePolicyOf(channel(150, customSource(rules)))).toBe(POOL_CUSTOM);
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

  it("theGrownUpLeftoversIsCustomUnlessAKidLeftoversIsOnInTheLineup", () => {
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
    expect(policyOfChannel(odds, lineupOf(odds))).toBe(POOL_CUSTOM);
    for (const state of ["shelf", "userHidden"] as ChannelState[]) {
      expect(
        policyOfChannel(
          odds,
          lineupOf(createLineupChannel({ ...kids, state }), odds),
        ),
      ).toBe(POOL_CUSTOM);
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
      POOL_CUSTOM,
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

  it("aCustomChannelStaysCustom", () => {
    expect(basePolicyOf(channel(150, customSource(rulesOf("alpha"))))).toBe(
      POOL_CUSTOM,
    );
  });

  // Fix round 2 (ADR-0028): with Kids' Odds & Ends off, the grown-up Odds & Ends lifts the grown-up hold only. Under its
  // ceiling an unclaimed Approved movie is still unrated and does not air.
  it("theGrownUpLeftoversFallbackStillReadsApprovedAsUnratedUnderACeiling", () => {
    const odds = channel(
      199,
      leftoversSource({ recipeKey: "odds-and-ends", maxRating: "G" }),
    );
    const policy = policyOfChannel(odds, lineupOf(odds));
    const snap = snapshot({
      items: [
        movie(idOf(1), { rating: "Approved" }),
        movie(idOf(2), { rating: "G" }),
      ],
    });
    for (const ceiling of ["G", "PG"]) {
      const pool = leftoversPool(snap, new Set(), ceiling, policy);
      expect({ ceiling, ids: pool.items.map((it) => it.id) }).toEqual({
        ceiling,
        ids: [idOf(2)],
      });
    }
  });

  // Catalog 8 (#1002): four ex-kids recipes are Family recipes now. Still held to PG (ever kid-safe), but not kid channels.
  it("aRecipeThatMovedToFamilyIsNoKidRecipeButKidsOnlyOnesStayKid", () => {
    const recipe = (key: string) => {
      const found = StarterCatalog.recipe(key);
      if (found === null) throw new Error(`no recipe ${key}`);
      return found;
    };
    for (const key of StarterCatalog.KIDS_KEYS_NOW_FAMILY) {
      expect({ key, kid: isKidRecipe(recipe(key)) }).toEqual({
        key,
        kid: false,
      });
      expect(policyOfRecipe(recipe(key))).toBe(POOL_GROWN_UP);
      expect(StarterCatalog.EVER_KID_SAFE_KEYS.has(key)).toBe(true);
    }
    // The Kids band.
    for (const key of ["little-farm", "small-sleuths"]) {
      expect({ key, kid: isKidRecipe(recipe(key)) }).toEqual({
        key,
        kid: true,
      });
      expect(policyOfRecipe(recipe(key))).toBe(POOL_KIDS_ONLY);
    }
    // A family recipe that is new at catalog 8 is not a kid recipe either.
    expect(isKidRecipe(recipe("prime-time-pals"))).toBe(false);
  });

  it("aFamilyNumberedChannelIsNoKidChannelUnlessItsKeyIsAKidKey", () => {
    // The rules are any rules: only the key and the number matter here (the key's own recipe is a kid one in General).
    const keyed = (key: string, number: number) =>
      channel(
        number,
        starterSource({
          recipeKey: key,
          edited: false,
          rules: rulesOf("alpha"),
        }),
      );
    expect(isKidChannel(keyed("once-upon", 36))).toBe(false);
    expect(isKidChannel(keyed("prime-time-pals", 60))).toBe(false);
    expect(isKidChannel(keyed("little-farm", 2))).toBe(true);
    // Retired at catalogs 9 and 10 (#995, #996): a stored copy is still a kid channel by key, whatever its number.
    expect(isKidChannel(keyed("tiny-chefs", 80))).toBe(true);
    expect(isKidChannel(keyed("tall-tales-club", 72))).toBe(true);
    expect(isKidChannel(keyed("lights-out", 44))).toBe(true);
    expect(isKidChannel(channel(20, customSource(rulesOf("alpha"))))).toBe(
      true,
    );
    expect(isKidChannel(channel(40, customSource(rulesOf("alpha"))))).toBe(
      false,
    );
  });

  // Catalog 9 retires Lights Out and Tall Tales Club (#995). A stored copy is still a kids-only channel by key.
  it("aRetiredKidKeyKeepsItsKidHold", () => {
    const keyed = (key: string, number: number) =>
      channel(
        number,
        starterSource({
          recipeKey: key,
          edited: false,
          rules: rulesOf("alpha"),
        }),
      );
    for (const [key, number] of [
      ["lights-out", 44],
      ["tall-tales-club", 72],
      ["tiny-chefs", 80],
    ] as const) {
      expect(StarterCatalog.recipe(key)).toBeNull();
      expect({ key, policy: basePolicyOf(keyed(key, number)) }).toEqual({
        key,
        policy: POOL_KIDS_ONLY,
      });
    }
  });

  // A retired kid recipe migrates to a keyless custom channel that keeps its ID (`starter:<key>`). A deliberate divergence
  // from the reference (its isKidChannel reads the key only from a starter or leftovers source), narrowing only: such a
  // channel is a kid channel by that ID, whatever its number. Deletable with #222.
  const customWithId = (id: string, number: number | null) =>
    createLineupChannel({
      id: channelId(id),
      defaultNumber: number,
      numberOverride: null,
      nameOverride: null,
      state: "on",
      source: customSource(rulesOf("alpha")),
      onSinceMs: 0n,
    });

  it("aCustomChannelThatKeepsAKidKeyIdIsAKidChannelAtAnyNumber", () => {
    for (const id of [
      "starter:lights-out",
      "starter:tall-tales-club",
      "starter:little-farm",
      "leftovers:kids-odds-and-ends",
    ]) {
      for (const number of [2, 44, 72, 150, 700]) {
        const c = customWithId(id, number);
        expect({ id, number, kid: isKidChannel(c) }).toEqual({
          id,
          number,
          kid: true,
        });
        expect(basePolicyOf(c)).toBe(POOL_KIDS_ONLY);
      }
    }
    // Numberless (shelved) too.
    expect(isKidChannel(customWithId("starter:lights-out", null))).toBe(true);
  });

  it("aCustomChannelWithAnyOtherIdIsNoKidChannelOutsideTheKidsBand", () => {
    for (const id of [
      // A key that moved to Family at catalog 8, and a grown-up key.
      "starter:once-upon",
      "starter:western",
      // Not exactly a kid key: a prefix or suffix, another separator, an extra part.
      "starter:lights-out-2",
      "starter:lights",
      "starter:lights-out:x",
      "xstarter:lights-out",
      "starter-lights-out",
      "starter:",
      "starter",
      "lights-out",
      // Another kind of id, even with a kid key after it.
      "custom:lights-out",
      "custom:1",
      "other:tall-tales-club",
      // A leftovers ID with a grown-up key, and with a kid key under another kind.
      "leftovers:odds-and-ends",
      "leftovers:family-odds-and-ends",
      "customleftovers:kids-odds-and-ends",
      // Case and whitespace variants of a kid ID are not the ID.
      "Starter:lights-out",
      "STARTER:lights-out",
      "starter:Lights-Out",
      "starter:LIGHTS-OUT",
      "starter: lights-out",
      "starter:lights-out ",
      " starter:lights-out",
      "starter :lights-out",
      "leftovers:Kids-Odds-And-Ends",
      "leftovers: kids-odds-and-ends",
    ]) {
      const c = customWithId(id, 150);
      expect({ id, kid: isKidChannel(c) }).toEqual({ id, kid: false });
      expect(basePolicyOf(c)).toBe(POOL_CUSTOM);
    }
  });
});
