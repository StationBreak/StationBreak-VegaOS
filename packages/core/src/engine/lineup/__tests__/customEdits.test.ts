// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId, type ChannelId } from "../../../model/channelId";
import { NO_EXTRAS, type ChannelRules } from "../../../rules/types";
import {
  SERVER,
  USER,
  recipeOf,
  testCatalog,
} from "../../../testing/catalogFixtures";
import { rules, sourceGenre } from "../../../testing/curationFixtures";
import { DAY_MS, copyChannel } from "../../../testing/plannerFixtures";
import { POOL_KIDS_ONLY } from "../../poolPolicy";
import { basePolicyOf, isKidChannel } from "../kidStatus";
import {
  createLineup,
  createLineupChannel,
  customSource,
  LineupIds,
  starterSource,
  unusableSource,
  type ChannelState,
  type Lineup,
  type LineupChannel,
} from "../lineup";
import { LineupDefaults, type IntRange } from "../lineupDefaults";
import { copyRules } from "../planning";
import {
  LineupEdits,
  addCustomEdit,
  clearNumberEdit,
  numberTaken,
  removeCustomEdit,
  replaceCustomEdit,
  reseedEdit,
  setNumberEdit,
  type LineupEdit,
} from "../lineupEdits";
import { BAND_NUMBERS } from "../recipe";
import { StarterCatalog } from "../starterCatalog";

// Ported from CustomEditsTest.kt, one to one: the lineup edits for custom channels (F2.3): adding, replacing, reseeding
// and removing.

const catalog = testCatalog([recipeOf("western", 310)], {
  retiredNumbers: new Set([601]),
});

function rulesOf(name: string, seed = 1n): ChannelRules {
  return copyRules(rules([sourceGenre("drama")]), { name, seed });
}

function custom(
  name: string,
  number: number | null,
  state: ChannelState = "on",
  seed = 1n,
): LineupChannel {
  return createLineupChannel({
    id: channelId(`custom:${name}`),
    defaultNumber: null,
    numberOverride: number,
    nameOverride: null,
    state,
    source: customSource(rulesOf(name, seed)),
    onSinceMs: 5n,
  });
}

function starter(key: string, number: number): LineupChannel {
  return createLineupChannel({
    id: LineupIds.starter(key),
    defaultNumber: number,
    numberOverride: null,
    nameOverride: null,
    state: "on",
    source: starterSource({
      recipeKey: key,
      edited: false,
      rules: rulesOf(key),
    }),
    onSinceMs: 5n,
  });
}

function lineupOf(...channels: LineupChannel[]): Lineup {
  return createLineup({
    serverId: SERVER,
    userId: USER,
    catalogVersion: 1,
    utcOffsetMinutes: 0,
    finalised: true,
    channels,
  });
}

function apply(lineup: Lineup, edit: LineupEdit) {
  return LineupEdits.apply(lineup, edit, 99n, 99n + DAY_MS, catalog);
}

function applied(lineup: Lineup, edit: LineupEdit): Lineup {
  const outcome = apply(lineup, edit);
  if (outcome.kind !== "applied") {
    throw new Error(`Expected Applied but was ${JSON.stringify(outcome)}`);
  }
  return outcome.lineup;
}

function refusal(lineup: Lineup, edit: LineupEdit) {
  const outcome = apply(lineup, edit);
  if (outcome.kind !== "refused") {
    throw new Error("Expected Refused but was Applied");
  }
  return outcome.refusal;
}

function byId(lineup: Lineup, id: ChannelId): LineupChannel {
  const found = lineup.channels.find((c) => c.id.value === id.value);
  if (found === undefined) {
    throw new Error("Collection contains no element matching the predicate.");
  }
  return found;
}

function numberOf(channel: LineupChannel): number | null {
  return channel.numberOverride ?? channel.defaultNumber;
}

function customRules(channel: LineupChannel): ChannelRules {
  if (channel.source.kind !== "custom") throw new Error("Not custom");
  return channel.source.rules;
}

function seedOf(lineup: Lineup, id: ChannelId): bigint {
  return customRules(byId(lineup, id)).seed;
}

function customsFilling(range: IntRange): LineupChannel[] {
  return Array.from({ length: range.last - range.first + 1 }, (_, i) =>
    custom(`c${range.first + i}`, range.first + i),
  );
}

const newId = channelId("custom:new");
const mine = channelId("custom:mine");
const hiddenId = channelId("custom:hidden");
const western = LineupIds.starter("western");
const anyRules = rulesOf("x");
const kidKey = [...StarterCatalog.EVER_KID_SAFE_KEYS][0] as string;

describe("CustomEdits", () => {
  it("addCustomMakesAnOnChannelAtTheNumber", () => {
    const lineup = lineupOf(starter("western", 310));

    const added = byId(
      applied(
        lineup,
        addCustomEdit({
          id: newId,
          rules: rulesOf("New"),
          number: 650,
          band: null,
        }),
      ),
      newId,
    );

    expect(added.state).toBe("on");
    expect(numberOf(added)).toBe(650);
    expect(added.onSinceMs).toBe(99n);
    expect(added.nameOverride).toBeNull();
    expect(added.defaultNumber).toBeNull();
    expect(added.source).toEqual(customSource(rulesOf("New")));
  });

  it("addCustomRefusesATakenIdAndANumberOrOutOfRange", () => {
    const lineup = lineupOf(starter("western", 310), custom("mine", 650));
    const add = (id: ChannelId, number: number, kids = false) =>
      addCustomEdit({
        id,
        rules: anyRules,
        number,
        band: kids ? "kids" : null,
      });

    expect(refusal(lineup, add(mine, 700))).toEqual({ kind: "idTaken" });
    expect(refusal(lineup, add(newId, 650))).toEqual(numberTaken(mine));
    expect(refusal(lineup, add(newId, 310))).toEqual(numberTaken(western));
    expect(refusal(lineup, add(newId, 0))).toEqual({ kind: "outOfRange" });
    expect(refusal(lineup, add(newId, 1000))).toEqual({ kind: "outOfRange" });
    expect(refusal(lineup, add(newId, 700, true))).toEqual({
      kind: "kidsBandOnly",
    });
  });

  it("addCustomAtAKidNumberIsAKidChannel", () => {
    const added = byId(
      applied(
        lineupOf(starter("western", 310)),
        addCustomEdit({
          id: newId,
          rules: rulesOf("Kids"),
          number: 5,
          band: "kids",
        }),
      ),
      newId,
    );

    expect(isKidChannel(added)).toBe(true);
    expect(basePolicyOf(added)).toEqual(POOL_KIDS_ONLY);
  });

  it("replaceCustomKeepsStateAndOnSince", () => {
    const lineup = lineupOf(
      starter("western", 310),
      custom("mine", 650, "userHidden"),
    );

    const after = byId(
      applied(
        lineup,
        replaceCustomEdit({
          id: mine,
          rules: rulesOf("Renamed"),
          number: 651,
          band: null,
        }),
      ),
      mine,
    );

    expect(after.state).toBe("userHidden");
    expect(after.onSinceMs).toBe(5n);
    expect(numberOf(after)).toBe(651);
    expect(customRules(after).name).toBe("Renamed");
  });

  it("replaceCustomKeepsTheStoredSeedNotTheCallers", () => {
    const lineup = lineupOf(
      starter("western", 310),
      custom("mine", 650, "on", 7n),
    );

    const after = applied(
      lineup,
      replaceCustomEdit({
        id: mine,
        rules: rulesOf("mine", 9n),
        number: 650,
        band: null,
      }),
    );

    expect(seedOf(after, mine)).toBe(7n);
  });

  it("reseedChangesOnlyTheSeed", () => {
    const lineup = lineupOf(
      starter("western", 310),
      custom("mine", 650, "on", 7n),
    );
    const id = mine;

    const after = applied(lineup, reseedEdit(id, 11n));

    expect(seedOf(after, id)).toBe(11n);
    const expected = copyChannel(byId(lineup, id), {
      source: customSource(rulesOf("mine", 11n)),
    });
    expect(after).toEqual(
      createLineup({
        ...lineup,
        channels: [lineup.channels[0] as LineupChannel, expected],
      }),
    );
  });

  it("reseedOfAChannelThatDoesNotShuffleIsRefused", () => {
    const inOrder = copyRules(rulesOf("mine"), {
      formatVersion: 2,
      ordering: {
        mode: "inOrder",
        caps: null,
        repeatGapMinutes: null,
        pairUpToMinutes: null,
        extras: NO_EXTRAS,
      },
    });
    const channel = copyChannel(custom("mine", 650), {
      source: customSource(inOrder),
    });
    const lineup = lineupOf(starter("western", 310), channel);

    expect(refusal(lineup, reseedEdit(mine, 11n))).toEqual({
      kind: "notShuffle",
    });
  });

  it("reseedOfANonCustomOrNoChannelIsRefused", () => {
    const lineup = lineupOf(starter("western", 310), custom("mine", 650));

    expect(refusal(lineup, reseedEdit(western, 1n))).toEqual({
      kind: "notCustom",
    });
    expect(refusal(lineup, reseedEdit(channelId("nope"), 1n))).toEqual({
      kind: "unknownChannel",
    });
  });

  it("saveBetweenReshufflesReadAndApplyIsKept", () => {
    const id = mine;
    const lineup = lineupOf(
      starter("western", 310),
      custom("mine", 650, "on", 7n),
    );
    const read = customRules(byId(lineup, id));

    const reshuffled = applied(lineup, reseedEdit(id, 11n));
    const saved = applied(
      reshuffled,
      replaceCustomEdit({
        id,
        rules: copyRules(read, { name: "New name" }),
        number: 650,
        band: null,
      }),
    );

    expect(seedOf(saved, id)).toBe(11n);
    expect(customRules(byId(saved, id)).name).toBe("New name");
  });

  it("addCustomWithNoNumberTakesTheFirstFreeInside", () => {
    const add = addCustomEdit({
      id: newId,
      rules: rulesOf("a"),
      number: null,
      band: null,
    });
    const first = applied(lineupOf(starter("western", 310)), add);
    expect(numberOf(byId(first, newId))).toBe(600);

    // 601 is retired in this catalog, so the next free one is 602.
    const second = applied(
      first,
      addCustomEdit({
        id: channelId("custom:b"),
        rules: rulesOf("b"),
        number: null,
        band: null,
      }),
    );
    expect(numberOf(byId(second, channelId("custom:b")))).toBe(602);

    // A stale pair: both read the same lineup; the second apply, on the first's result, cannot collide.
    const stale = lineupOf(starter("western", 310));
    const a = applied(
      stale,
      addCustomEdit({
        id: channelId("custom:a"),
        rules: rulesOf("a"),
        number: null,
        band: null,
      }),
    );
    const b = applied(
      a,
      addCustomEdit({
        id: channelId("custom:b"),
        rules: rulesOf("b"),
        number: null,
        band: null,
      }),
    );
    expect(
      new Set([
        numberOf(byId(b, channelId("custom:a"))),
        numberOf(byId(b, channelId("custom:b"))),
      ]),
    ).toEqual(new Set([600, 602]));
  });

  it("addCustomWithNoNumberAndAFullBandIsNoFreeNumber", () => {
    const full = lineupOf(
      starter("western", 310),
      ...customsFilling(LineupDefaults.CUSTOM_NUMBERS),
    );

    expect(
      refusal(
        full,
        addCustomEdit({
          id: newId,
          rules: anyRules,
          number: null,
          band: null,
        }),
      ),
    ).toEqual({ kind: "noFreeNumber" });
  });

  it("addCustomForKidsWithNoNumberTakesTheKidsBand", () => {
    const lineup = lineupOf(starter("western", 310));
    const added = applied(
      lineup,
      addCustomEdit({
        id: newId,
        rules: rulesOf("k"),
        number: null,
        band: "kids",
      }),
    );

    expect(numberOf(byId(added, newId))).toBe(1);
  });

  it("replaceCustomMovesToAFreeNumber", () => {
    const lineup = lineupOf(starter("western", 310), custom("mine", 650));

    const after = applied(
      lineup,
      replaceCustomEdit({
        id: mine,
        rules: rulesOf("mine"),
        number: 700,
        band: null,
      }),
    );

    expect(numberOf(byId(after, mine))).toBe(700);
  });

  it("replaceCustomRefusesATakenNumberWithoutASwap", () => {
    const lineup = lineupOf(starter("western", 310), custom("mine", 650));

    expect(
      refusal(
        lineup,
        replaceCustomEdit({
          id: mine,
          rules: rulesOf("mine"),
          number: 310,
          band: null,
        }),
      ),
    ).toEqual(numberTaken(western));
  });

  it("replaceCustomSwapsWithTheNamedHolder", () => {
    const lineup = lineupOf(starter("western", 310), custom("mine", 650));

    const after = applied(
      lineup,
      replaceCustomEdit({
        id: mine,
        rules: rulesOf("mine"),
        number: 310,
        swapWith: western,
        band: null,
      }),
    );

    expect(numberOf(byId(after, mine))).toBe(310);
    expect(numberOf(byId(after, western))).toBe(650);
  });

  it("replaceCustomRefusesASwapThatSendsAGrownUpHolderIntoTheKidsBand", () => {
    const lineup = lineupOf(
      starter("western", 310),
      custom("kid", 5),
      custom("mine", 650),
    );
    const kid = channelId("custom:kid");

    // The kid channel moves to 650 and the grown-up holder would take 5.
    expect(
      refusal(
        lineup,
        replaceCustomEdit({
          id: kid,
          rules: rulesOf("kid"),
          number: 650,
          swapWith: mine,
          band: null,
        }),
      ),
    ).toEqual({ kind: "kidsBandOnly" });
  });

  it("replaceCustomIntoTheKidsBandMakesAKidChannel", () => {
    const lineup = lineupOf(starter("western", 310), custom("mine", 650));

    const after = byId(
      applied(
        lineup,
        replaceCustomEdit({
          id: mine,
          rules: rulesOf("mine"),
          number: 7,
          band: "kids",
        }),
      ),
      mine,
    );

    expect(numberOf(after)).toBe(7);
    expect(isKidChannel(after)).toBe(true);
    expect(basePolicyOf(after)).toEqual(POOL_KIDS_ONLY);
  });

  it("aSwapNeverTakesAKidCustomHolderOutOfTheKidsBand", () => {
    const kid = channelId("custom:kid");
    const lineup = lineupOf(
      starter("western", 310),
      custom("kid", 5),
      custom("mine", 650),
    );

    const edit = replaceCustomEdit({
      id: mine,
      rules: rulesOf("mine"),
      number: 5,
      swapWith: kid,
      band: "kids",
    });

    expect(refusal(lineup, edit)).toEqual({ kind: "kidsBandOnly" });
  });

  it("aSwapMayMoveAKidStarterHolderBecauseItStaysKid", () => {
    const kidStarter = starter(kidKey, 5);
    const lineup = lineupOf(
      starter("western", 310),
      kidStarter,
      custom("mine", 650),
    );

    const after = applied(
      lineup,
      replaceCustomEdit({
        id: mine,
        rules: rulesOf("mine"),
        number: 5,
        swapWith: kidStarter.id,
        band: "kids",
      }),
    );

    expect(numberOf(byId(after, kidStarter.id))).toBe(650);
    expect(isKidChannel(byId(after, kidStarter.id))).toBe(true);
    expect(isKidChannel(byId(after, mine))).toBe(true);
  });

  it("setNumberNeverTakesAKidCustomHolderOutOfTheKidsBand", () => {
    // The kid-safe starter is outside the band (kid by its key); the custom kid channel holds 5.
    const kidStarter = starter(kidKey, 150);
    const lineup = lineupOf(
      starter("western", 310),
      kidStarter,
      custom("kid", 5),
    );

    const edit = setNumberEdit(kidStarter.id, 5, channelId("custom:kid"));

    expect(refusal(lineup, edit)).toEqual({ kind: "kidsBandOnly" });
  });

  it("setNumberCannotTakeAKidCustomChannelOutOfTheKidsBand", () => {
    const kid = channelId("custom:kid");
    const lineup = lineupOf(starter("western", 310), custom("kid", 5));

    expect(refusal(lineup, setNumberEdit(kid, 700))).toEqual({
      kind: "kidsBandOnly",
    });
    // Within the band is fine.
    expect(numberOf(byId(applied(lineup, setNumberEdit(kid, 6)), kid))).toBe(6);
  });

  it("clearNumberCannotEndAKidCustomChannelsKidStatus", () => {
    const kid = channelId("custom:kid");
    const kidChannel = copyChannel(custom("kid", 5), { defaultNumber: 700 });
    const lineup = lineupOf(starter("western", 310), kidChannel);

    expect(refusal(lineup, clearNumberEdit(kid))).toEqual({
      kind: "kidsBandOnly",
    });
  });

  it("aKidSafeStarterStaysKidAtAnyNumber", () => {
    const kidStarter = starter(kidKey, 5);
    const lineup = lineupOf(starter("western", 310), kidStarter);

    const after = byId(
      applied(lineup, setNumberEdit(kidStarter.id, 700)),
      kidStarter.id,
    );

    expect(isKidChannel(after)).toBe(true);
  });

  it("replaceCustomWithNoNumberKeepsANumberAlreadyInTheRequestedBand", () => {
    const lineup = lineupOf(
      starter("western", 310),
      custom("mine", 650),
      custom("kid", 5),
    );

    const grownUp = byId(
      applied(
        lineup,
        replaceCustomEdit({
          id: mine,
          rules: rulesOf("mine"),
          number: null,
          band: null,
        }),
      ),
      mine,
    );
    const kid = applied(
      lineup,
      replaceCustomEdit({
        id: channelId("custom:kid"),
        rules: rulesOf("kid"),
        number: null,
        band: "kids",
      }),
    );

    expect(numberOf(grownUp)).toBe(650);
    expect(numberOf(byId(kid, channelId("custom:kid")))).toBe(5);
  });

  it("replaceCustomOutOfTheKidsBandMakesAGrownUpChannel", () => {
    const lineup = lineupOf(starter("western", 310), custom("kid", 5));
    const kid = channelId("custom:kid");

    const after = byId(
      applied(
        lineup,
        replaceCustomEdit({
          id: kid,
          rules: rulesOf("kid"),
          number: 700,
          band: null,
        }),
      ),
      kid,
    );

    expect(numberOf(after)).toBe(700);
    expect(isKidChannel(after)).toBe(false);
  });

  it("replaceCustomWithNoNumberTakesTheFirstFreeInTheRightBand", () => {
    const lineup = lineupOf(
      starter("western", 310),
      custom("mine", 650),
      custom("kid", 1),
    );

    const toKids = byId(
      applied(
        lineup,
        replaceCustomEdit({
          id: mine,
          rules: rulesOf("mine"),
          number: null,
          band: "kids",
        }),
      ),
      mine,
    );
    const grownUp = replaceCustomEdit({
      id: channelId("custom:kid"),
      rules: rulesOf("kid"),
      number: null,
      band: null,
    });
    const toGrownUp = applied(lineup, grownUp);

    expect(numberOf(toKids)).toBe(2);
    expect(numberOf(byId(toGrownUp, channelId("custom:kid")))).toBe(600);
    const full = lineupOf(
      starter("western", 310),
      custom("mine", 650),
      ...customsFilling(BAND_NUMBERS.kids),
    );
    const noRoom = replaceCustomEdit({
      id: mine,
      rules: rulesOf("mine"),
      number: null,
      band: "kids",
    });
    expect(refusal(full, noRoom)).toEqual({ kind: "noFreeNumber" });
  });

  it("replaceAStarterIsNotCustom", () => {
    const lineup = lineupOf(starter("western", 310), custom("mine", 650));

    expect(
      refusal(
        lineup,
        replaceCustomEdit({
          id: western,
          rules: anyRules,
          number: 311,
          band: null,
        }),
      ),
    ).toEqual({ kind: "notCustom" });
    const unknown = replaceCustomEdit({
      id: channelId("nope"),
      rules: anyRules,
      number: 311,
      band: null,
    });
    expect(refusal(lineup, unknown)).toEqual({ kind: "unknownChannel" });
  });

  it("removeCustomDropsTheChannel", () => {
    const hidden = custom("hidden", 651, "userHidden");
    const lineup = lineupOf(
      starter("western", 310),
      custom("mine", 650),
      hidden,
    );

    const after = applied(
      applied(lineup, removeCustomEdit(mine)),
      removeCustomEdit(hiddenId),
    );

    expect(after.channels.map((c) => c.id)).toEqual([western]);
  });

  it("removeTheLastOnIsRefused", () => {
    const lineup = lineupOf(
      custom("mine", 650),
      custom("hidden", 651, "userHidden"),
    );

    expect(refusal(lineup, removeCustomEdit(mine))).toEqual({
      kind: "lastOn",
    });
  });

  it("removeAnUnusableCustomChannelIsRefusedBecauseItsDataCannotBeRead", () => {
    const unreadable = unusableSource("{}");
    const newer = createLineupChannel({
      id: channelId("custom:newer"),
      defaultNumber: null,
      numberOverride: 640,
      nameOverride: null,
      state: "on",
      source: unreadable,
      onSinceMs: 5n,
    });
    const lineup = lineupOf(starter("western", 310), newer);

    expect(refusal(lineup, removeCustomEdit(newer.id))).toEqual({
      kind: "notCustom",
    });
  });

  it("removeAStarterIsNotCustom", () => {
    const lineup = lineupOf(starter("western", 310), custom("mine", 650));

    expect(refusal(lineup, removeCustomEdit(western))).toEqual({
      kind: "notCustom",
    });
  });

  it("firstFreeCustomStartsAt600AndSkipsUsedAndRetired", () => {
    expect(
      LineupEdits.firstFreeCustom(
        lineupOf(starter("western", 310)),
        null,
        catalog,
      ),
    ).toBe(600);
    // 600 is used (default or override), 601 is retired.
    const lineup = lineupOf(
      starter("western", 310),
      custom("mine", 600),
      custom("other", 603),
    );
    expect(LineupEdits.firstFreeCustom(lineup, null, catalog)).toBe(602);
  });

  it("freeCustomNumbersListsEveryFreeNumberInOrderAndFirstFreeIsItsHead", () => {
    // 600 is used (an override), 601 is retired, 603 is used.
    const lineup = lineupOf(
      starter("western", 310),
      custom("mine", 600),
      custom("other", 603),
    );
    const free = LineupEdits.freeCustomNumbers(lineup, null, catalog);

    expect(free.slice(0, 3)).toEqual([602, 604, 605]);
    expect(free).toHaveLength(
      LineupDefaults.CUSTOM_NUMBERS.last -
        LineupDefaults.CUSTOM_NUMBERS.first +
        1 -
        3,
    );
    expect(free[0] ?? null).toBe(
      LineupEdits.firstFreeCustom(lineup, null, catalog),
    );
    const kidsFull = lineupOf(
      starter("w", 310),
      ...customsFilling(BAND_NUMBERS.kids),
    );
    expect(LineupEdits.freeCustomNumbers(kidsFull, "kids", catalog)).toEqual(
      [],
    );
  });

  it("firstFreeCustomForKidsIsInTheKidsBand", () => {
    const lineup = lineupOf(
      starter("western", 310),
      custom("a", 1),
      custom("b", 2),
    );

    expect(LineupEdits.firstFreeCustom(lineup, "kids", catalog)).toBe(3);
  });

  it("firstFreeCustomIsNullWhenTheBandIsFull", () => {
    const full = lineupOf(
      starter("western", 310),
      ...customsFilling(LineupDefaults.CUSTOM_NUMBERS),
    );
    expect(LineupEdits.firstFreeCustom(full, null, catalog)).toBeNull();

    const kidsFull = lineupOf(
      starter("western", 310),
      ...customsFilling(BAND_NUMBERS.kids),
    );
    expect(LineupEdits.firstFreeCustom(kidsFull, "kids", catalog)).toBeNull();
  });
});
