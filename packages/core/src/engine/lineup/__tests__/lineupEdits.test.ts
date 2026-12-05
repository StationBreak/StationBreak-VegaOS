// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId, type ChannelId } from "../../../model/channelId";
import {
  SERVER,
  USER,
  recipeOf,
  testCatalog,
} from "../../../testing/catalogFixtures";
import { rules, sourceGenre } from "../../../testing/curationFixtures";
import { DAY_MS, copyChannel } from "../../../testing/plannerFixtures";
import { forAllCases, type SeededGen } from "../../../testing/seededGen";
import { copyRules } from "../planning";
import { isKidChannel } from "../kidStatus";
import {
  CHANNEL_STATES,
  createLineup,
  createLineupChannel,
  customSource,
  leftoversSource,
  LineupIds,
  starterSource,
  unusableSource,
  type ChannelState,
  type Lineup,
  type LineupChannel,
} from "../lineup";
import { startsAfter, lineupDayEndingAt } from "../lineupDay";
import { LineupDefaults } from "../lineupDefaults";
import { householdFor } from "../lineupRoll";
import {
  LineupEdits,
  addCustomEdit,
  clearNumberEdit,
  numberTaken,
  removeCustomEdit,
  replaceCustomEdit,
  reseedEdit,
  setNumberEdit,
  switchOffEdit,
  switchOnEdit,
  useMyCollectionsEdit,
  type ChannelEdit,
  type EditRefusal,
  type LineupEdit,
} from "../lineupEdits";
import { StarterCatalog } from "../starterCatalog";

// Ported from LineupEditsTest.kt, one to one.

// A real kid key: isKidChannel reads StarterCatalog.EVER_KID_SAFE_KEYS, not the catalog passed to the edits.
const kidKey = [...StarterCatalog.EVER_KID_SAFE_KEYS][0] as string;

const catalog = testCatalog(
  [
    recipeOf("western", 310),
    recipeOf("mystery", 205),
    recipeOf("spicy", 330, { optIn: true }),
  ],
  { retiredNumbers: new Set([301]) },
);

const someRules = rules([sourceGenre("drama")]);

function starter(
  key: string,
  number: number | null,
  state: ChannelState = "on",
  override: number | null = null,
  id: ChannelId = LineupIds.starter(key),
): LineupChannel {
  return createLineupChannel({
    id,
    defaultNumber: number,
    numberOverride: override,
    nameOverride: null,
    state,
    source: starterSource({ recipeKey: key, edited: false, rules: someRules }),
    onSinceMs: 5n,
  });
}

function custom(
  name: string,
  number: number | null,
  state: ChannelState = "shelf",
): LineupChannel {
  return createLineupChannel({
    id: channelId(`custom:${name}`),
    defaultNumber: null,
    numberOverride: number,
    nameOverride: null,
    state,
    source: customSource(someRules),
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

function refusal(lineup: Lineup, edit: LineupEdit): EditRefusal {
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

const western = LineupIds.starter("western");
const mystery = LineupIds.starter("mystery");

const CASES = 300;
const EDITS = 12;

function randomLineup(gen: SeededGen): Lineup {
  const count = gen.nextIntIn(2, 8);
  const numbers = [
    ...new Set([
      1,
      2,
      3,
      150,
      205,
      310,
      311,
      320,
      700,
      701,
      ...Array.from({ length: 9 }, (_, i) => 4 + i),
    ]),
  ];
  const picked = new Set<number>();
  const channels: LineupChannel[] = [];
  for (let i = 0; i < count; i++) {
    const candidate = numbers[gen.nextInt(numbers.length)] as number;
    let number: number | null = null;
    if (gen.chance(80) && !picked.has(candidate)) {
      picked.add(candidate);
      number = candidate;
    }
    const state: ChannelState =
      number === null ? "shelf" : gen.pick(CHANNEL_STATES);
    const id = channelId(`c${i}`);
    switch (gen.nextInt(3)) {
      case 0:
        channels.push(
          starter(i === 0 ? kidKey : `k${i}`, number, state, null, id),
        );
        break;
      case 1:
        channels.push(copyChannel(custom(`c${i}`, number, state), { id }));
        break;
      default:
        channels.push(starter("western", number, state, null, id));
    }
  }
  return lineupOf(...channels);
}

function randomEdit(gen: SeededGen, lineup: Lineup): ChannelEdit {
  const ids = [...lineup.channels.map((c) => c.id), channelId("ghost")];
  const id = gen.pick(ids);
  const holders = lineup.channels.filter((c) => numberOf(c) !== null);
  const number =
    holders.length > 0 && gen.chance(60)
      ? (numberOf(gen.pick(holders)) as number)
      : gen.nextIntIn(0, 1001);
  const swap = gen.chance(50) ? gen.pick(ids) : null;
  const fresh = channelId(`n${gen.nextIntIn(0, 3)}`);
  const newRules = copyRules(someRules, { seed: BigInt(gen.nextIntIn(0, 99)) });
  switch (gen.nextInt(8)) {
    case 0:
      return switchOnEdit(id, gen.chance(50));
    case 1:
      return switchOffEdit(id);
    case 2:
      return setNumberEdit(id, number, swap);
    case 3:
      return clearNumberEdit(id, swap);
    case 4: {
      const given = gen.chance(50) ? null : number;
      return addCustomEdit({
        id: fresh,
        rules: newRules,
        number: given,
        band: gen.chance(30) ? "kids" : null,
      });
    }
    case 5: {
      const given = gen.chance(50) ? number : null;
      return replaceCustomEdit({
        id,
        rules: newRules,
        number: given,
        swapWith: swap,
        band: gen.chance(30) ? "kids" : null,
      });
    }
    case 6:
      return reseedEdit(id, newRules.seed);
    default:
      return removeCustomEdit(id);
  }
}

// Kids off is only the owner's switch: a channel other than the edited one never stops being a kid channel, and the
// edited one only by a replace without the kids flag.
function assertKidStatusKept(
  before: Lineup,
  edit: ChannelEdit,
  after: Lineup,
): void {
  const lost = before.channels.filter((old) => {
    const now = after.channels.find((c) => c.id.value === old.id.value);
    return now !== undefined && isKidChannel(old) && !isKidChannel(now);
  });
  for (const old of lost) {
    const allowed =
      old.id.value === edit.id.value &&
      edit.kind === "replaceCustom" &&
      edit.band === null;
    if (!allowed) {
      throw new Error(
        `${old.id.value} stopped being a kid channel by ${edit.kind}`,
      );
    }
  }
}

// What an applied custom edit must have kept: the stored seed through a replace, only the seed through a reseed.
function assertCustomEdit(
  before: Lineup,
  edit: ChannelEdit,
  after: Lineup,
): void {
  const old = before.channels.find((c) => c.id.value === edit.id.value);
  const now = after.channels.find((c) => c.id.value === edit.id.value);
  const oldRules = old?.source.kind === "custom" ? old.source.rules : null;
  const newRules = now?.source.kind === "custom" ? now.source.rules : null;
  assertKidStatusKept(before, edit, after);
  switch (edit.kind) {
    case "replaceCustom":
      expect(newRules?.seed).toEqual(oldRules?.seed);
      expect(now?.state).toEqual(old?.state);
      break;
    case "reseed":
      expect(newRules).toEqual(
        oldRules === null ? null : copyRules(oldRules, { seed: edit.seed }),
      );
      expect(now).toEqual(
        old === undefined || now === undefined
          ? undefined
          : copyChannel(old, { source: now.source }),
      );
      break;
    case "addCustom":
      expect(now?.state).toBe("on");
      if (edit.band === "kids")
        expect(isKidChannel(now as LineupChannel)).toBe(true);
      break;
    default:
      break;
  }
}

describe("LineupEdits", () => {
  it("switchOnTurnsAShelfOrHiddenChannelOnAndStampsTheTime", () => {
    const lineup = lineupOf(
      starter("western", 310, "shelf"),
      starter("mystery", 205, "userHidden"),
    );
    const after = applied(
      applied(lineup, switchOnEdit(western)),
      switchOnEdit(mystery),
    );
    for (const id of [western, mystery]) {
      expect(byId(after, id).state).toBe("on");
      expect(byId(after, id).onSinceMs).toBe(99n);
    }
  });

  it("switchOnAnOnChannelChangesNothing", () => {
    const lineup = lineupOf(starter("western", 310));
    expect(applied(lineup, switchOnEdit(western))).toEqual(lineup);
  });

  it("switchOnGivesANumberlessKidChannelTheLowestFreeKidsNumber", () => {
    const kid = starter(kidKey, null, "shelf");
    const lineup = lineupOf(
      starter("western", 310),
      starter("mystery", 1),
      starter("other", null, "on", 2),
      kid,
    );
    const after = applied(lineup, switchOnEdit(kid.id));
    expect(byId(after, kid.id).numberOverride).toBe(3);
    expect(byId(after, kid.id).defaultNumber).toBeNull();
  });

  it("switchOnGivesAStarterTheLowestFreeNumberInItsRecipeBand", () => {
    const lineup = lineupOf(
      starter("western", null, "shelf"),
      starter("other", 300),
      custom("x", 303),
    );
    expect(
      numberOf(byId(applied(lineup, switchOnEdit(western)), western)),
    ).toBe(302);
  });

  it("switchOnSkipsDefaultAndRetiredNumbers", () => {
    // 300 is another channel's default (although overridden away), 301 is retired.
    const lineup = lineupOf(
      starter("western", null, "shelf"),
      starter("other", 300, "on", 700),
    );
    const after = applied(lineup, switchOnEdit(western));
    expect(byId(after, western).numberOverride).toBe(302);
  });

  it("switchOnGivesGrownUpLeftoversTheGeneralBandAndACustomChannelItsOwnBand", () => {
    const odds = createLineupChannel({
      id: LineupIds.leftovers("odds"),
      defaultNumber: null,
      numberOverride: null,
      nameOverride: null,
      state: "shelf",
      source: leftoversSource({ recipeKey: "odds", maxRating: null }),
      onSinceMs: 0n,
    });
    const mine = custom("mine", null);
    const after = applied(
      applied(lineupOf(odds, mine), switchOnEdit(odds.id)),
      switchOnEdit(mine.id),
    );
    expect(numberOf(byId(after, odds.id))).toBe(100);
    expect(numberOf(byId(after, mine.id))).toBe(
      LineupDefaults.CUSTOM_NUMBERS.first,
    );
  });

  it("switchOnFallsBackToTheLowestFreeNumberFrom100", () => {
    // A starter whose recipe has left the catalog has no band.
    const orphan = starter("gone", null, "shelf");
    const lineup = lineupOf(
      orphan,
      starter("other", 100),
      starter("more", 101),
    );
    expect(
      numberOf(byId(applied(lineup, switchOnEdit(orphan.id)), orphan.id)),
    ).toBe(102);
  });

  it("switchOnWithNoFreeNumberIsRefused", () => {
    const full = Array.from({ length: 99 }, (_, i) =>
      starter(`k${i + 1}`, i + 1),
    );
    const kid = starter(kidKey, null, "shelf");
    const lineup = lineupOf(kid, ...full);
    expect(refusal(lineup, switchOnEdit(kid.id))).toEqual({
      kind: "noFreeNumber",
    });
  });

  it("switchOnIsNeverRefusedForAFullLineup", () => {
    // A full lineup: the planner's picks and two more channels. The switch-on is never refused, however full. What it
    // costs at the boundary is the seat rule's (`lineupPlannerSeatRule.test.ts`), not an edit's.
    const on = Array.from(
      { length: LineupDefaults.PLANNER_PICKS + 2 },
      (_, i) => starter(`k${i}`, 300 + i),
    );
    const lineup = lineupOf(
      starter("western", null, "shelf", null, western),
      ...on,
    );
    const after = applied(lineup, switchOnEdit(western));
    expect(after.channels.filter((c) => c.state === "on")).toHaveLength(
      LineupDefaults.PLANNER_PICKS + 3,
    );
  });

  it("switchOnRefusesAnUnusableChannel", () => {
    const bad = createLineupChannel({
      id: channelId("bad"),
      defaultNumber: 5,
      numberOverride: null,
      nameOverride: null,
      state: "shelf",
      source: unusableSource("{}"),
      onSinceMs: 0n,
    });
    expect(refusal(lineupOf(bad), switchOnEdit(bad.id))).toEqual({
      kind: "notSwitchable",
    });
  });

  it("switchOnRefusesAnOptInStarterUnconfirmed", () => {
    const spicy = LineupIds.starter("spicy");
    const lineup = lineupOf(starter("spicy", 330, "shelf"));
    expect(refusal(lineup, switchOnEdit(spicy))).toEqual({
      kind: "optInNotConfirmed",
    });
    const confirmed = applied(lineup, switchOnEdit(spicy, true));
    expect(byId(confirmed, spicy).state).toBe("on");
  });

  it("anEditOfAnUnknownChannelIsRefused", () => {
    const lineup = lineupOf(starter("western", 310));
    const ghost = channelId("ghost");
    const edits: LineupEdit[] = [
      switchOnEdit(ghost),
      switchOffEdit(ghost),
      setNumberEdit(ghost, 5),
      clearNumberEdit(ghost),
    ];
    for (const edit of edits) {
      expect(refusal(lineup, edit)).toEqual({ kind: "unknownChannel" });
    }
  });

  it("switchOffHidesAnOnOrShelvedChannel", () => {
    const other = LineupIds.starter("other");
    const shelved = starter("other", 300, "shelf");
    const lineup = lineupOf(
      starter("western", 310),
      starter("mystery", 205),
      shelved,
    );
    const after = applied(
      applied(lineup, switchOffEdit(western)),
      switchOffEdit(other),
    );
    expect(byId(after, western).state).toBe("userHidden");
    expect(byId(after, other).state).toBe("userHidden");
    expect(byId(after, mystery).state).toBe("on");
  });

  it("switchOffRefusesTheLastOnChannel", () => {
    const lineup = lineupOf(
      starter("western", 310),
      starter("mystery", 205, "shelf"),
    );
    expect(refusal(lineup, switchOffEdit(western))).toEqual({
      kind: "lastOn",
    });
  });

  // PR 5 final round, item 6: a channel the planner switched on for the boundary is not on the air yet, so switching it
  // off takes nothing off the air: it goes back on the shelf even when it is the only channel switched on.
  it("switchOffOfAChannelStartingAtTheBoundaryIsAllowedWhenItIsTheOnlyOneOn", () => {
    const starting = copyChannel(starter("western", 310), {
      onSinceMs: 99n + DAY_MS,
    });
    const lineup = lineupOf(starting, starter("mystery", 205, "shelf"));

    const after = applied(lineup, switchOffEdit(western));

    expect(byId(after, western).state).toBe("shelf");
    // One already on the air is still the last one on.
    expect(
      refusal(lineupOf(starter("western", 310)), switchOffEdit(western)),
    ).toEqual({ kind: "lastOn" });
  });

  // A viewer's SwitchOn of a channel the planner switched on for the boundary puts it on the air now, as the viewer's
  // choice.
  it("switchOnOfAChannelStartingAtTheBoundaryAirsItNow", () => {
    const starting = copyChannel(starter("western", 310), {
      onSinceMs: 99n + DAY_MS,
    });
    const lineup = lineupOf(starting, starter("mystery", 205));

    const channel = byId(applied(lineup, switchOnEdit(western)), western);

    expect(channel.state).toBe("on");
    expect(channel.onSinceMs).toBe(99n);
    expect(channel.chosenByViewer).toBe(true);
    expect(startsAfter(channel, lineupDayEndingAt(99n + DAY_MS))).toBe(false);
  });

  // The consent gate comes first: an opt-in channel starting at the boundary is not put on the air without it.
  it("switchOnOfAnOptInChannelStartingAtTheBoundaryStillNeedsTheConfirmation", () => {
    const starting = copyChannel(starter("spicy", 330), {
      onSinceMs: 99n + DAY_MS,
    });
    const lineup = lineupOf(starting, starter("mystery", 205));
    const spicy = LineupIds.starter("spicy");

    expect(refusal(lineup, switchOnEdit(spicy))).toEqual({
      kind: "optInNotConfirmed",
    });
    expect(
      byId(applied(lineup, switchOnEdit(spicy, true)), spicy).onSinceMs,
    ).toBe(99n);
  });

  it("setNumberRefusesZeroAnd1000", () => {
    const lineup = lineupOf(starter("western", 310));
    expect(refusal(lineup, setNumberEdit(western, 0))).toEqual({
      kind: "outOfRange",
    });
    expect(refusal(lineup, setNumberEdit(western, 1000))).toEqual({
      kind: "outOfRange",
    });
    expect(
      numberOf(byId(applied(lineup, setNumberEdit(western, 999)), western)),
    ).toBe(999);
  });

  it("setNumberRefusesTheKidsBandForAGrownUpStarter", () => {
    // "western" is no kid key and sits at 310, outside the Kids band.
    const lineup = lineupOf(starter("western", 310));
    expect(refusal(lineup, setNumberEdit(western, 20))).toEqual({
      kind: "kidsBandOnly",
    });
  });

  it("setNumberAllowsAKidChannelOutsideTheKidsBand", () => {
    const kid = starter(kidKey, 5);
    const after = applied(
      lineupOf(kid, starter("western", 310)),
      setNumberEdit(kid.id, 450),
    );
    expect(numberOf(byId(after, kid.id))).toBe(450);
  });

  // Retired at catalogs 9 and 10 (#995, #996): a stored copy is a custom channel that keeps its `starter:<key>` ID and so is
  // a kid channel at any number. Each is edited from its shipped number.
  describe.each([
    ["lights-out", 44],
    ["tall-tales-club", 72],
    ["tiny-chefs", 80],
  ] as const)("the retired kid channel %s at %i", (key, shipped) => {
    const retired = (number: number): LineupChannel =>
      createLineupChannel({
        id: LineupIds.starter(key),
        defaultNumber: null,
        numberOverride: number,
        nameOverride: null,
        state: "on",
        source: customSource(someRules),
        onSinceMs: 5n,
      });
    const id = LineupIds.starter(key);

    it("renumbersToAHighNumberAndIntoTheKidsBand", () => {
      for (const number of [150, 5]) {
        const after = applied(
          lineupOf(retired(shipped), starter("western", 310)),
          setNumberEdit(id, number),
        );
        expect({ number, got: numberOf(byId(after, id)) }).toEqual({
          number,
          got: number,
        });
      }
    });

    it("swapsWithAGrownUpChannelOutsideTheBandAndNeverSendsOneInto", () => {
      // From a high number the grown-up holder takes it and the retired channel goes to 310.
      const swapped = applied(
        lineupOf(retired(150), starter("western", 310)),
        setNumberEdit(id, 310, western),
      );
      expect(numberOf(byId(swapped, id))).toBe(310);
      expect(numberOf(byId(swapped, western))).toBe(150);
      // From inside the Kids band, the swap would put the grown-up channel in the Kids band: refused.
      expect(
        refusal(
          lineupOf(retired(20), starter("western", 310)),
          setNumberEdit(id, 310, western),
        ),
      ).toEqual({ kind: "kidsBandOnly" });
      // From its shipped number, a Family or Teen number, the grown-up holder would land below its band floor (General, 100):
      // refused (#1097; this row was a swap before the band floors were ported).
      expect(
        refusal(
          lineupOf(retired(shipped), starter("western", 310)),
          setNumberEdit(id, 310, western),
        ),
      ).toEqual({ kind: "belowBand", needs: "general" });
    });
  });

  it("setNumberAllowsAKidChannelInsideTheKidsBand", () => {
    const kid = starter(kidKey, 5);
    expect(
      numberOf(byId(applied(lineupOf(kid), setNumberEdit(kid.id, 40)), kid.id)),
    ).toBe(40);
  });

  it("setNumberReportsTheHolderWithoutSwap", () => {
    const lineup = lineupOf(starter("western", 310), starter("mystery", 205));
    expect(refusal(lineup, setNumberEdit(western, 205))).toEqual(
      numberTaken(mystery),
    );
  });

  it("setNumberChecksRangeAndKidsBandBeforeTaken", () => {
    const lineup = lineupOf(starter("western", 310), starter("mystery", 20));
    expect(refusal(lineup, setNumberEdit(western, 20))).toEqual({
      kind: "kidsBandOnly",
    });
  });

  it("setNumberWithTheMatchingSwapTradesNumbers", () => {
    const lineup = lineupOf(starter("western", 310), starter("mystery", 205));
    const after = applied(lineup, setNumberEdit(western, 205, mystery));
    expect(numberOf(byId(after, western))).toBe(205);
    expect(numberOf(byId(after, mystery))).toBe(310);
  });

  it("everyViewerEditMarksTheChannel", () => {
    const edits: [LineupChannel, (id: ChannelId) => LineupEdit][] = [
      [starter("western", 310, "shelf"), (id) => switchOnEdit(id)],
      [starter("western", 310), (id) => switchOffEdit(id)],
      [starter("western", 310), (id) => setNumberEdit(id, 350)],
      [starter("western", 310, "on", 350), (id) => clearNumberEdit(id)],
    ];
    for (const [channel, edit] of edits) {
      const lineup = lineupOf(channel, starter("mystery", 205));
      expect(byId(lineup, western).chosenByViewer).toBe(false);

      const after = applied(lineup, edit(western));

      expect(byId(after, western).chosenByViewer).toBe(true);
      expect(byId(after, mystery).chosenByViewer).toBe(false);
    }
  });

  it("aSwapMarksBothChannels", () => {
    const lineup = lineupOf(
      starter("western", 310),
      starter("mystery", 205),
      starter("other", 300),
    );

    const after = applied(lineup, setNumberEdit(western, 205, mystery));

    expect(byId(after, western).chosenByViewer).toBe(true);
    expect(byId(after, mystery).chosenByViewer).toBe(true);
    expect(byId(after, LineupIds.starter("other")).chosenByViewer).toBe(false);
  });

  it("replaceCustomWithASwapMarksTheSwapHolder", () => {
    const mine = custom("mine", 650, "on");
    const lineup = lineupOf(
      mine,
      custom("other", 651, "on"),
      starter("western", 310),
    );
    const edit = replaceCustomEdit({
      id: mine.id,
      rules: someRules,
      number: 651,
      swapWith: channelId("custom:other"),
      band: null,
    });

    const after = applied(lineup, edit);

    expect(numberOf(byId(after, channelId("custom:other")))).toBe(650);
    expect(byId(after, channelId("custom:other")).chosenByViewer).toBe(true);
    expect(byId(after, western).chosenByViewer).toBe(false);
  });

  it("useMyCollectionsSetsTheFlagAndTheBasis", () => {
    const lineup = lineupOf(starter("western", 310), starter("mystery", 205));
    const after = applied(lineup, useMyCollectionsEdit(false));

    expect(after.useMyCollections).toBe(false);
    expect(after.curationBasis).toEqual({
      fromMs: 99n + DAY_MS,
      on: new Set(),
      household: true,
    });
    expect(householdFor(after, 99n + DAY_MS - 1n)).toBe(true);
    expect(householdFor(after, 99n + DAY_MS)).toBe(false);
    // no channel changes, and none is marked as chosen
    expect(after.channels).toEqual(lineup.channels);
    const back = applied(after, useMyCollectionsEdit(true));
    expect(back.useMyCollections).toBe(true);
    // the pending basis is kept, so today is not changed
    expect(back.curationBasis).toEqual(after.curationBasis);
  });

  it("theSameValueChangesNothing", () => {
    const lineup = lineupOf(starter("western", 310));
    expect(applied(lineup, useMyCollectionsEdit(true))).toEqual(lineup);
  });

  it("removingACustomChannelPrunesTheCurationBasis", () => {
    const mine = custom("mine", 650, "on");
    const base = lineupOf(mine, starter("western", 310));
    const lineup = createLineup({
      ...base,
      curationBasis: {
        fromMs: 5n,
        on: new Set([mine.id, western]),
        household: false,
      },
    });

    const after = applied(lineup, removeCustomEdit(mine.id));

    expect(after.curationBasis?.on).toEqual(new Set([western]));
  });

  it("onlyAStarterHoldsAShelfReasonAndOnlyAStarterOrCustomLeaves", () => {
    expect(() =>
      copyChannel(custom("a", 650), { shelfReason: "empty" }),
    ).toThrow(RangeError);
    // A retired starter kept as a custom channel may carry a leave time.
    expect(copyChannel(custom("a", 650), { leavesAtMs: 1n }).leavesAtMs).toBe(
      1n,
    );
    expect(
      copyChannel(starter("western", 310), { leavesAtMs: 1n }).leavesAtMs,
    ).toBe(1n);
  });

  // Ported from LineupEditsTest.kt (#1148): a retired starter set to leave that the viewer rewrites or reshuffles is theirs now:
  // it stays on, marked touched.
  it("rewritingOrReshufflingARetiredStarterThatIsLeavingKeepsItOn", () => {
    const leaving = createLineupChannel({
      id: channelId("custom:starter:gone"),
      defaultNumber: null,
      numberOverride: 650,
      nameOverride: null,
      state: "on",
      source: customSource(someRules),
      onSinceMs: 5n,
      leavesAtMs: 1_000n,
    });
    const lineup = lineupOf(leaving);
    const edits: LineupEdit[] = [
      replaceCustomEdit({
        id: leaving.id,
        rules: someRules,
        number: null,
        band: null,
      }),
      reseedEdit(leaving.id, 7n),
    ];
    for (const edit of edits) {
      const after = byId(applied(lineup, edit), leaving.id);
      expect({ edit: edit.kind, leaves: after.leavesAtMs }).toEqual({
        edit: edit.kind,
        leaves: null,
      });
      expect(after.viewerChoice).toBe("touched");
      expect(after.state).toBe("on");
    }
  });

  // Not in Fire's test: only the viewer's rewrite or reshuffle keeps it; a channel that is not leaving is left as it is (no mark
  // is invented), and a higher mark is never lowered.
  it("keepingARetiredStarterDoesNotInventAMarkOrLowerOne", () => {
    const plain = copyChannel(custom("mine", 650, "on"), {});
    const out = applied(
      lineupOf(plain, starter("western", 310)),
      replaceCustomEdit({
        id: plain.id,
        rules: someRules,
        number: null,
        band: null,
      }),
    );
    expect(byId(out, plain.id).viewerChoice).toBe("none");
  });

  it("swapWithAChannelThatNoLongerHoldsTheNumberIsRefused", () => {
    const lineup = lineupOf(
      starter("western", 310),
      starter("mystery", 205),
      starter("other", 300),
    );
    const other = LineupIds.starter("other");
    const edit = setNumberEdit(western, 205, other);
    expect(refusal(lineup, edit)).toEqual(numberTaken(mystery));
  });

  it("swapRefusesSendingAGrownUpChannelIntoTheKidsBand", () => {
    const kid = starter(kidKey, 5);
    const lineup = lineupOf(kid, starter("western", 310));
    const edit = setNumberEdit(kid.id, 310, western);
    expect(refusal(lineup, edit)).toEqual({ kind: "kidsBandOnly" });
  });

  it("swapGivesTheHolderANumberWhenTheEditedChannelHadNone", () => {
    const shelved = starter("western", null, "shelf");
    const lineup = lineupOf(shelved, starter("mystery", 205));
    const after = applied(lineup, setNumberEdit(western, 205, mystery));
    expect(numberOf(byId(after, western))).toBe(205);
    // 205 is now held, so the holder takes the next free number in its band.
    expect(numberOf(byId(after, mystery))).toBe(200);
  });

  it("settingAChannelToItsOwnNumberChangesNothing", () => {
    const lineup = lineupOf(starter("western", 310, "on", 700));
    expect(applied(lineup, setNumberEdit(western, 700))).toEqual(lineup);
  });

  it("anOverrideEqualToTheDefaultIsStoredAsNull", () => {
    const lineup = lineupOf(starter("western", 310, "on", 700));
    expect(
      byId(applied(lineup, setNumberEdit(western, 310)), western)
        .numberOverride,
    ).toBeNull();
    const moved = applied(
      lineupOf(starter("western", 310)),
      setNumberEdit(western, 320),
    );
    expect(byId(moved, western).numberOverride).toBe(320);
  });

  it("clearNumberGoesBackToTheDefault", () => {
    const lineup = lineupOf(starter("western", 310, "on", 700));
    const after = applied(lineup, clearNumberEdit(western));
    expect(byId(after, western).numberOverride).toBeNull();
    expect(numberOf(byId(after, western))).toBe(310);
  });

  it("clearNumberWithoutADefaultChangesNothing", () => {
    const lineup = lineupOf(custom("mine", 700));
    expect(applied(lineup, clearNumberEdit(channelId("custom:mine")))).toEqual(
      lineup,
    );
  });

  it("clearNumberReportsTheHolderOfTheDefault", () => {
    const lineup = lineupOf(
      starter("western", 310, "on", 700),
      starter("mystery", 205, "on", 310),
    );
    expect(refusal(lineup, clearNumberEdit(western))).toEqual(
      numberTaken(mystery),
    );
  });

  it("clearNumberWithSwapTradesNumbers", () => {
    const lineup = lineupOf(
      starter("western", 310, "on", 700),
      starter("mystery", 205, "on", 310),
    );
    const after = applied(lineup, clearNumberEdit(western, mystery));
    expect(numberOf(byId(after, western))).toBe(310);
    expect(numberOf(byId(after, mystery))).toBe(700);
  });

  it("everyAppliedLineupKeepsTheInvariants", () => {
    let appliedCount = 0;
    let refusedCount = 0;
    forAllCases("lineup-edits", 0x45444954n, CASES, (gen) => {
      let lineup = randomLineup(gen);
      for (let step = 0; step < EDITS; step++) {
        const edit = randomEdit(gen, lineup);
        const outcome = LineupEdits.apply(
          lineup,
          edit,
          7n,
          7n + DAY_MS,
          catalog,
        );
        if (outcome.kind === "applied") {
          // Building a Lineup checks the invariants; this also checks nothing else was lost.
          const ids = lineup.channels.map((c) => c.id.value);
          const after = outcome.lineup.channels.map((c) => c.id.value);
          if (edit.kind === "addCustom") {
            expect(after).toEqual([...ids, edit.id.value]);
          } else if (edit.kind === "removeCustom") {
            expect(after).toEqual(ids.filter((x) => x !== edit.id.value));
          } else {
            expect(after).toEqual(ids);
          }
          assertCustomEdit(lineup, edit, outcome.lineup);
          lineup = outcome.lineup;
          appliedCount++;
        } else {
          refusedCount++;
        }
      }
    });
    expect(appliedCount).toBeGreaterThan(1_000);
    expect(refusedCount).toBeGreaterThan(1_000);
  });
});

// Ported from LineupEditsTest.kt (#1147): a channel set to leave at the boundary does not count as on for the last-on rule, or
// switching off the other one would leave no channel on after the boundary. The removeCustom rows are not in Fire's test (it
// pins switchOff only); the guard is one function in both.
describe("the last-on guard counts only the channels that stay", () => {
  const leaving = (): LineupChannel =>
    copyChannel(starter("mystery", 205), { leavesAtMs: 99n + DAY_MS });

  it("switchOffRefusesTheLastChannelThatStaysWhenTheOtherOneIsLeaving", () => {
    const lineup = lineupOf(starter("western", 310), leaving());
    expect(refusal(lineup, switchOffEdit(western))).toEqual({ kind: "lastOn" });
  });

  it("switchOffOfALeavingChannelIsAllowedWhileAnotherStays", () => {
    const lineup = lineupOf(starter("western", 310), leaving());
    expect(byId(applied(lineup, switchOffEdit(mystery)), mystery).state).toBe(
      "userHidden",
    );
  });

  it("removeCustomRefusesTheLastChannelThatStays", () => {
    const mine = custom("mine", 650, "on");
    const lineup = lineupOf(mine, leaving());
    expect(refusal(lineup, removeCustomEdit(mine.id))).toEqual({
      kind: "lastOn",
    });
  });

  it("removeCustomOfALeavingChannelAndOfOneAmongSeveralStayingIsAllowed", () => {
    const mine = custom("mine", 650, "on");
    const lineup = lineupOf(mine, starter("western", 310), leaving());
    expect(applied(lineup, removeCustomEdit(mine.id)).channels.length).toBe(2);
  });

  it("with nothing leaving the guard is the old one: the only channel on stays on", () => {
    const only = lineupOf(starter("western", 310));
    expect(refusal(only, switchOffEdit(western))).toEqual({ kind: "lastOn" });
  });
});
