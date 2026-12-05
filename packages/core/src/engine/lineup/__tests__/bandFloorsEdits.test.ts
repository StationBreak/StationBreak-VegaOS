// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId, type ChannelId } from "../../../model/channelId";
import {
  AFTER_HOURS_KEY,
  isAdultMarked,
  withAdultMark,
} from "../../../rules/adultMark";
import type { ChannelRules } from "../../../rules/types";
import {
  SERVER,
  USER,
  recipeOf,
  testCatalog,
} from "../../../testing/catalogFixtures";
import { DAY_MS } from "../../../testing/plannerFixtures";
import { Src, rules } from "../../../testing/snapshots";
import {
  channelNumber,
  createLineup,
  createLineupChannel,
  customSource,
  LineupIds,
  starterSource,
  type Lineup,
  type LineupChannel,
} from "../lineup";
import {
  LineupEdits,
  acknowledgeMovedEdit,
  addCustomEdit,
  clearNumberEdit,
  numberTaken,
  replaceCustomEdit,
  setNumberEdit,
  switchOnEdit,
  type EditRefusal,
  type LineupEdit,
} from "../lineupEdits";
import { movedNotice } from "../movedNotice";
import { StarterCatalog } from "../starterCatalog";
import type { Band } from "../recipe";

// Ported from BandFloorsTest.kt (#1097, #1108), the number-path half: no Adult channel below 100, no Teen below 67, no Family
// below 34, on every path that gives a channel a number. A channel may always move up a band, never down. (The stored-move half,
// `FloorMigration`, is `floorMigration.test.ts`.)

const kidKey = [...StarterCatalog.EVER_KID_SAFE_KEYS][0] as string;
const catalog = testCatalog(
  [recipeOf("western", 310), recipeOf("family", 40), recipeOf("teen", 70)],
  { retiredNumbers: new Set([100, 601]) },
);

const rulesOf = (max: string | null = null): ChannelRules =>
  rules([Src.genre("drama")], { maxRating: max });

function make(
  id: ChannelId,
  def: number | null,
  override: number | null,
  source: LineupChannel["source"],
  state: LineupChannel["state"] = "on",
): LineupChannel {
  return createLineupChannel({
    id,
    defaultNumber: def,
    numberOverride: override,
    nameOverride: null,
    state,
    source,
    onSinceMs: 5n,
  });
}

const custom = (
  name: string,
  number: number | null,
  ceiling: string | null = null,
  r: ChannelRules = rulesOf(ceiling),
) => make(channelId(`custom:${name}`), null, number, customSource(r), "on");

const starter = (
  key: string,
  def: number | null,
  override: number | null = null,
) =>
  make(
    LineupIds.starter(key),
    def,
    override,
    starterSource({ recipeKey: key, edited: false, rules: rulesOf() }),
  );

const lineupOf = (...channels: LineupChannel[]): Lineup =>
  createLineup({
    serverId: SERVER,
    userId: USER,
    catalogVersion: 1,
    utcOffsetMinutes: 0,
    finalised: true,
    channels,
  });

const apply = (lineup: Lineup, edit: LineupEdit) =>
  LineupEdits.apply(lineup, edit, 99n, 99n + DAY_MS, catalog);
function applied(lineup: Lineup, edit: LineupEdit): Lineup {
  const outcome = apply(lineup, edit);
  if (outcome.kind !== "applied") {
    throw new Error(`Expected applied, was ${JSON.stringify(outcome)}`);
  }
  return outcome.lineup;
}
function refusal(lineup: Lineup, edit: LineupEdit): EditRefusal {
  const outcome = apply(lineup, edit);
  if (outcome.kind !== "refused") throw new Error("Expected refused");
  return outcome.refusal;
}
const numberOf = (lineup: Lineup, c: LineupChannel) =>
  channelNumber(
    lineup.channels.find((x) => x.id.value === c.id.value) as LineupChannel,
  );
const below = (needs: Band): EditRefusal => ({ kind: "belowBand", needs });
const general = below("general");
const teen = below("teen");
const add = (
  id: string,
  ceiling: string | null,
  number: number | null,
  r: ChannelRules = rulesOf(ceiling),
) =>
  addCustomEdit({
    id: channelId(`custom:${id}`),
    rules: r,
    number,
    band: null,
  });

describe("band floors on every number path", () => {
  it("addingACustomChannelBelowItsFloorIsRefused", () => {
    const lineup = lineupOf(starter("western", 310));
    expect(refusal(lineup, add("a", null, 50))).toEqual(general);
    expect(refusal(lineup, add("a", "R", 99))).toEqual(general);
    expect(refusal(lineup, add("a", "TV-14", 66))).toEqual(teen);
    expect(
      refusal(lineup, add("a", "PG", 40, withAdultMark(rulesOf("PG"), true))),
    ).toEqual(general);
    for (const [ceiling, number] of [
      [null, 101],
      ["R", 101],
      ["TV-14", 67],
      ["PG", 34],
      ["PG", 650],
    ] as const) {
      const got = applied(lineup, add("a", ceiling, number));
      expect({
        ceiling,
        number,
        got: numberOf(got, custom("a", null)),
      }).toEqual({
        ceiling,
        number,
        got: number,
      });
    }
  });

  it("aNumberThatIsTakenIsStillReportedAsTaken", () => {
    const holder = custom("held", 40, "PG");
    const lineup = lineupOf(starter("western", 310), holder);
    expect(refusal(lineup, add("a", "PG", 40))).toEqual(numberTaken(holder.id));
  });

  it("settingANumberBelowTheFloorIsRefusedForCustomAndBuiltInChannels", () => {
    const mine = custom("mine", 650);
    const pg = custom("pg", 651, "PG");
    const teenOne = starter("teen", 70);
    const familyOne = starter("family", 40);
    const lineup = lineupOf(
      starter("western", 310),
      mine,
      pg,
      teenOne,
      familyOne,
    );
    expect(refusal(lineup, setNumberEdit(mine.id, 50))).toEqual(general);
    expect(
      refusal(lineup, setNumberEdit(LineupIds.starter("western"), 99)),
    ).toEqual(general);
    expect(refusal(lineup, setNumberEdit(teenOne.id, 66))).toEqual(teen);
    // The way up and the band's own first number stay open.
    expect(numberOf(applied(lineup, setNumberEdit(pg.id, 34)), pg)).toBe(34);
    expect(
      numberOf(applied(lineup, setNumberEdit(teenOne.id, 67)), teenOne),
    ).toBe(67);
    expect(
      numberOf(applied(lineup, setNumberEdit(familyOne.id, 34)), familyOne),
    ).toBe(34);
    expect(
      channelNumber(
        applied(lineup, setNumberEdit(LineupIds.starter("western"), 150))
          .channels[0],
      ),
    ).toBe(150);
    // A Family channel moving up to a Teen or Adult number is fine; a grown-up into 1 to 33 is the Kids band's.
    expect(refusal(lineup, setNumberEdit(mine.id, 20))).toEqual({
      kind: "kidsBandOnly",
    });
    expect(refusal(lineup, setNumberEdit(familyOne.id, 33))).toEqual({
      kind: "kidsBandOnly",
    });
  });

  it("clearingANumberBackToTheDefaultKeepsTheFloor", () => {
    const western = starter("western", 310, 400);
    const lineup = lineupOf(western);
    expect(
      numberOf(applied(lineup, clearNumberEdit(western.id)), western),
    ).toBe(310);
  });

  it("aSwapIsRefusedWhenEitherChannelWouldLandBelowItsFloor", () => {
    const adult = custom("adult", 700);
    const pg = custom("pg", 40, "PG");
    const pg2 = custom("pg2", 50, "PG");
    const lineup = lineupOf(starter("western", 310), adult, pg, pg2);
    // The edited channel would land below: the adult one at the Family one's number.
    expect(refusal(lineup, setNumberEdit(adult.id, 40, pg.id))).toEqual(
      general,
    );
    // The holder would land below: the Family one at the adult one's number sends the adult one to 40.
    expect(refusal(lineup, setNumberEdit(pg.id, 700, adult.id))).toEqual(
      general,
    );
    // Two Family channels trade freely.
    const after = applied(lineup, setNumberEdit(pg.id, 50, pg2.id));
    expect(numberOf(after, pg)).toBe(50);
    expect(numberOf(after, pg2)).toBe(40);
  });

  it("raisingACeilingOnAPlacedChannelIsRefusedUnlessItMovesUp", () => {
    const pg = custom("pg", 40, "PG");
    const lineup = lineupOf(starter("western", 310), pg);
    // The channel is a Kids-tier one (family) while it stays, a Teens one at 67, a grown-up one from 100.
    const replace = (
      ceiling: string | null,
      number: number | null,
      band: Band | null = "family",
    ) =>
      replaceCustomEdit({ id: pg.id, rules: rulesOf(ceiling), number, band });
    // Family at 40 lifted to R (or no ceiling), number kept or not given: Adult below 100.
    expect(refusal(lineup, replace("R", null))).toEqual(general);
    expect(refusal(lineup, replace(null, 40))).toEqual(general);
    expect(refusal(lineup, replace("TV-14", 60))).toEqual(teen);
    // The same edit that moves it to an allowed number is applied.
    expect(numberOf(applied(lineup, replace("R", 700, null)), pg)).toBe(700);
    expect(numberOf(applied(lineup, replace("TV-14", 67, "teen")), pg)).toBe(
      67,
    );
    // Lowering a ceiling is always fine.
    const adult = custom("adult", 700, "R");
    const low = replaceCustomEdit({
      id: adult.id,
      rules: rulesOf("PG"),
      number: null,
      band: null,
    });
    expect(
      numberOf(applied(lineupOf(starter("western", 310), adult), low), adult),
    ).toBe(700);
  });

  it("aCopyOfAnAdultBuiltInStaysAboveOneHundredWhateverItsCeiling", () => {
    const copy = custom("copy", 650, "PG", withAdultMark(rulesOf("PG"), true));
    const lineup = lineupOf(starter("western", 310), copy);
    expect(refusal(lineup, setNumberEdit(copy.id, 45))).toEqual(general);
    // Saved with a kids switch and a Kids-band number, it is still adult: refused.
    const replace = replaceCustomEdit({
      id: copy.id,
      rules: withAdultMark(rulesOf("PG"), true),
      number: 5,
      band: "kids",
    });
    expect(refusal(lineup, replace)).toEqual(general);
  });

  it("kidChannelsAreUnchanged", () => {
    const kid = custom("kid", 12);
    const lineup = lineupOf(starter("western", 310), kid);
    expect(numberOf(applied(lineup, setNumberEdit(kid.id, 3)), kid)).toBe(3);
    expect(refusal(lineup, setNumberEdit(kid.id, 50))).toEqual({
      kind: "kidsBandOnly",
    });
    // The explicit switch (Kids off) is the one way out, as before.
    const off = replaceCustomEdit({
      id: kid.id,
      rules: rulesOf(),
      number: 700,
      band: null,
    });
    expect(numberOf(applied(lineup, off), kid)).toBe(700);
    // And a new kid channel in the Kids band, whatever its ceiling.
    const addKid = addCustomEdit({
      id: channelId("custom:k2"),
      rules: rulesOf(),
      number: 4,
      band: "kids",
    });
    expect(
      channelNumber(applied(lineup, addKid).channels[lineup.channels.length]),
    ).toBe(4);
  });

  // A starter with no default number (its band was full at the first choice) is placed by its recipe's band.
  it("aNumberlessStarterSwitchedOnIsHeldToItsRecipesBandFloor", () => {
    const family = make(
      LineupIds.starter("family"),
      null,
      null,
      starterSource({ recipeKey: "family", edited: false, rules: rulesOf() }),
      "shelf",
    );
    const teenOne = make(
      LineupIds.starter("teen"),
      null,
      null,
      starterSource({ recipeKey: "teen", edited: false, rules: rulesOf() }),
      "shelf",
    );
    const both = applied(lineupOf(family, teenOne), switchOnEdit(family.id));
    const on = applied(both, switchOnEdit(teenOne.id));
    expect(numberOf(on, family)).toBe(34);
    expect(numberOf(on, teenOne)).toBe(67);
    expect(numberOf(applied(on, setNumberEdit(family.id, 41)), family)).toBe(
      41,
    );
    expect(numberOf(applied(on, setNumberEdit(teenOne.id, 68)), teenOne)).toBe(
      68,
    );
    expect(refusal(on, setNumberEdit(family.id, 33))).toEqual({
      kind: "kidsBandOnly",
    });
    expect(refusal(on, setNumberEdit(teenOne.id, 66))).toEqual(teen);
    // The two swap numbers inside the safe bands without the Adult line: Family takes Teen's 67, Teen then 34.
    expect(refusal(on, setNumberEdit(family.id, 67, teenOne.id))).toEqual(teen);
  });

  // Not in Fire's test: when a number is both held and below the channel's floor, the floor is what is reported (`belowFloor` is
  // checked before `taken` on a renumber and on a replace), where an add reports the holder first.
  it("a number that is held and below the floor is reported as below the floor on a renumber and a replace", () => {
    const mine = custom("mine", 650);
    const holder = custom("held", 50);
    const lineup = lineupOf(starter("western", 310), mine, holder);
    expect(refusal(lineup, setNumberEdit(mine.id, 50))).toEqual(general);
    const replace = replaceCustomEdit({
      id: mine.id,
      rules: rulesOf(),
      number: 50,
      band: null,
    });
    expect(refusal(lineup, replace)).toEqual(general);
    expect(refusal(lineup, add("a", null, 50))).toEqual(numberTaken(holder.id));
  });

  // Not in Fire's test: a kid starter has floor 1, and a kid KEY stays a kid channel at any number (`leavesKids`), so it may move
  // out of the Kids band; it is never refused for its floor.
  it("a kid starter's floor is 1", () => {
    const kidStarter = starter(kidKey, 5);
    const lineup = lineupOf(starter("western", 310), kidStarter);
    expect(
      numberOf(applied(lineup, setNumberEdit(kidStarter.id, 3)), kidStarter),
    ).toBe(3);
    expect(
      numberOf(applied(lineup, setNumberEdit(kidStarter.id, 40)), kidStarter),
    ).toBe(40);
  });
});

// Ported from LineupEditsTest.kt (#1078, #1088): the young bands promise their audience by number, so After Hours never moves
// below 100, by a number, a swap, ClearNumber or ReplaceCustom. `ChannelFloors.needs` reads `isAfterHoursStarter`.
describe("After Hours never moves below 100", () => {
  const ah = LineupIds.starter(AFTER_HOURS_KEY);
  const western = LineupIds.starter("western");

  it("afterHoursCannotMoveBelow100ByANumberOrASwap", () => {
    const lineup = lineupOf(
      starter(AFTER_HOURS_KEY, 504),
      starter("western", 310),
      custom("low", 60),
    );
    for (const number of [40, 60, 80, 99]) {
      expect({
        number,
        got: refusal(lineup, setNumberEdit(ah, number)),
      }).toEqual({
        number,
        got: general,
      });
    }
    // Into the Kids band it is refused as not a kid channel, as any grown-up channel is.
    expect(refusal(lineup, setNumberEdit(ah, 1))).toEqual({
      kind: "kidsBandOnly",
    });
    expect(
      channelNumber(
        applied(lineup, setNumberEdit(ah, 101)).channels.find(
          (c) => c.id.value === ah.value,
        ) as LineupChannel,
      ),
    ).toBe(101);
    // The channel at 60 asking for 504 would send After Hours to 60.
    expect(
      refusal(lineup, setNumberEdit(channelId("custom:low"), 504, ah)),
    ).toEqual(general);
    // A grown-up built-in cannot move into 34 to 99 either (#1097): its floor is its band's.
    expect(refusal(lineup, setNumberEdit(western, 50))).toEqual(general);
  });

  // The same guard through ClearNumber and ReplaceCustom, each with a swap (#1088).
  it("afterHoursCannotBeSwappedBelow100ThroughClearNumberOrReplaceCustom", () => {
    // Western sits at 60 though its default is 310; After Hours holds 310. Clearing it would give After Hours 60.
    const cleared = lineupOf(
      starter("western", 310, 60),
      starter(AFTER_HOURS_KEY, 504, 310),
    );
    expect(refusal(cleared, clearNumberEdit(western, ah))).toEqual(general);
    // A custom channel at 60 saved at 504, After Hours' number, would send After Hours to 60.
    const mine = custom("low", 60);
    const replaced = lineupOf(starter(AFTER_HOURS_KEY, 504), mine);
    const replace = replaceCustomEdit({
      id: mine.id,
      rules: rulesOf(),
      number: 504,
      swapWith: ah,
      band: null,
    });
    expect(refusal(replaced, replace)).toEqual(general);
    // A swap at or above 100 still works.
    const high = custom("high", 700);
    const ok = replaceCustomEdit({
      id: high.id,
      rules: rulesOf(),
      number: 504,
      swapWith: ah,
      band: null,
    });
    expect(
      numberOf(
        applied(lineupOf(starter(AFTER_HOURS_KEY, 504), high), ok),
        starter(AFTER_HOURS_KEY, 504),
      ),
    ).toBe(700);
  });
});

// Not in Fire's test (Fire has the same gap): a rewrite of a copy of After Hours cannot drop the adult mark, so the copy stays adult
// (floor 100) whatever rules the edit carries.
describe("a rewrite keeps the adult mark of a copy", () => {
  const marked = withAdultMark(rulesOf("PG"), true);
  const replaceWith = (stored: ChannelRules, given: ChannelRules) => {
    const copy = custom("copy", 650, null, stored);
    const edit = replaceCustomEdit({
      id: copy.id,
      rules: given,
      number: null,
      band: null,
    });
    const out = applied(lineupOf(starter("western", 310), copy), edit);
    const after = out.channels.find((c) => c.id.value === copy.id.value);
    if (after === undefined || after.source.kind !== "custom") {
      throw new Error("lost");
    }
    return after.source.rules;
  };

  it("a marked copy stays marked when the edit carries unmarked rules", () => {
    expect(isAdultMarked(replaceWith(marked, rulesOf("PG")))).toBe(true);
  });

  it("an edit that carries the mark marks an unmarked stored copy, and neither marked stays unmarked", () => {
    expect(isAdultMarked(replaceWith(rulesOf(), marked))).toBe(true);
    expect(isAdultMarked(replaceWith(rulesOf(), rulesOf("PG")))).toBe(false);
  });

  it("the copy keeps its floor after the rewrite", () => {
    const rewritten = replaceWith(marked, rulesOf());
    const copy = custom("copy", 650, null, rewritten);
    expect(
      refusal(
        lineupOf(starter("western", 310), copy),
        setNumberEdit(copy.id, 45),
      ),
    ).toEqual(general);
  });
});

describe("AcknowledgeMoved", () => {
  // No Fire test (the engine edit is read by the domain's guide note): the pending notices are cleared, a lineup with none is
  // unchanged, and nothing else moves.
  it("clears the pending notices and nothing else", () => {
    const a = custom("a", 650);
    const base = lineupOf(starter("western", 310), a);
    const noted = createLineup({
      ...base,
      movedNotices: [movedNotice(a.id, 50, 650, 10n)],
    });
    const out = applied(noted, acknowledgeMovedEdit());
    expect(out.movedNotices).toEqual([]);
    expect(out.channels).toEqual(noted.channels);
    expect(applied(base, acknowledgeMovedEdit())).toEqual(base);
  });

  it("marks no channel as chosen by the viewer", () => {
    const a = custom("a", 650);
    const noted = createLineup({
      ...lineupOf(starter("western", 310), a),
      movedNotices: [movedNotice(a.id, 50, 650, 10n)],
    });
    const out = applied(noted, acknowledgeMovedEdit());
    expect(out.channels.every((c) => c.viewerChoice === "none")).toBe(true);
  });
});
