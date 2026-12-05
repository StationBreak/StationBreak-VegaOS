// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId, type ChannelId } from "../../../model/channelId";
import type { ChannelRules } from "../../../rules/types";
import {
  SERVER,
  USER,
  recipeOf,
  testCatalog,
} from "../../../testing/catalogFixtures";
import { DAY_MS } from "../../../testing/plannerFixtures";
import { Src, rules } from "../../../testing/snapshots";
import { isKidChannel } from "../kidStatus";
import {
  channelNumber,
  createLineup,
  createLineupChannel,
  customSource,
  type Lineup,
  type LineupChannel,
} from "../lineup";
import {
  LineupEdits,
  addCustomEdit,
  replaceCustomEdit,
  type EditRefusal,
  type LineupEdit,
} from "../lineupEdits";
import { BAND_NUMBERS, type Band } from "../recipe";

// Ported from CustomTierEditsTest.kt (#1152): a custom channel's tier is its number band (Tots 1..33, Kids 34..66, Teens 67..99);
// the edits keep to it. The port's band names are the code names: `kids` is Tots, `family` Kids, `teen` Teens.

const catalog = testCatalog([recipeOf("western", 310)]);
const newId = channelId("custom:new");
const mine = channelId("custom:mine");
const rulesOf = (max: string | null): ChannelRules =>
  rules([Src.genre("drama")], { maxRating: max });

const custom = (name: string, number: number, ceiling: string | null = "PG") =>
  createLineupChannel({
    id: channelId(`custom:${name}`),
    defaultNumber: null,
    numberOverride: number,
    nameOverride: null,
    state: "on",
    source: customSource(rulesOf(ceiling)),
    onSinceMs: 5n,
  });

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
const add = (
  number: number | null,
  band: Band | null,
  ceiling: string | null,
) => addCustomEdit({ id: newId, rules: rulesOf(ceiling), number, band });
const byId = (lineup: Lineup, id: ChannelId) =>
  lineup.channels.find((c) => c.id.value === id.value) as LineupChannel;
const numberOf = (lineup: Lineup, id: ChannelId) =>
  channelNumber(byId(lineup, id));
const filling = (band: Band) =>
  Array.from(
    { length: BAND_NUMBERS[band].last - BAND_NUMBERS[band].first + 1 },
    (_, i) =>
      custom(
        `c${BAND_NUMBERS[band].first + i}`,
        BAND_NUMBERS[band].first + i,
        null,
      ),
  );

describe("a custom channel's tier is its number band (#1152)", () => {
  it("aNewChannelWithNoNumberTakesTheFirstFreeNumberOfItsBand", () => {
    const lineup = lineupOf(custom("a", 34), custom("b", 67));
    expect(numberOf(applied(lineup, add(null, "family", "PG")), newId)).toBe(
      35,
    );
    expect(numberOf(applied(lineup, add(null, "teen", "TV-14")), newId)).toBe(
      68,
    );
    expect(numberOf(applied(lineup, add(null, "kids", "PG")), newId)).toBe(1);
  });

  it("aNumberOutsideTheRequestedBandIsRefusedTotsAsBefore", () => {
    const lineup = lineupOf(custom("a", 650));
    expect(refusal(lineup, add(40, "kids", "PG"))).toEqual({
      kind: "kidsBandOnly",
    });
    expect(refusal(lineup, add(5, "family", "PG"))).toEqual({
      kind: "outsideBand",
      band: "family",
    });
    expect(refusal(lineup, add(70, "family", "PG"))).toEqual({
      kind: "outsideBand",
      band: "family",
    });
    expect(refusal(lineup, add(40, "teen", "TV-14"))).toEqual({
      kind: "outsideBand",
      band: "teen",
    });
    expect(refusal(lineup, add(700, "teen", "TV-14"))).toEqual({
      kind: "outsideBand",
      band: "teen",
    });
    expect(refusal(lineup, add(700, "kids", "PG"))).toEqual({
      kind: "kidsBandOnly",
    });
  });

  it("aNumberInTheBandIsAddedAtItsCeilingFloor", () => {
    const lineup = lineupOf(custom("a", 700));
    expect(numberOf(applied(lineup, add(40, "family", "PG")), newId)).toBe(40);
    expect(numberOf(applied(lineup, add(80, "teen", "TV-14")), newId)).toBe(80);
    // PG is fine in the Teen band; PG-13 is not fine in the Family one (its floor is 67).
    expect(numberOf(applied(lineup, add(80, "teen", "PG")), newId)).toBe(80);
    expect(refusal(lineup, add(40, "family", "PG-13"))).toEqual({
      kind: "belowBand",
      needs: "teen",
    });
    expect(refusal(lineup, add(80, "teen", "R"))).toEqual({
      kind: "belowBand",
      needs: "general",
    });
  });

  it("eachYoungBandRunsOutOnItsOwn", () => {
    const familyFull = lineupOf(...filling("family"));
    const teenFull = lineupOf(...filling("teen"));
    expect(refusal(familyFull, add(null, "family", "PG"))).toEqual({
      kind: "noFreeNumber",
    });
    expect(refusal(teenFull, add(null, "teen", "TV-14"))).toEqual({
      kind: "noFreeNumber",
    });
    // A full band leaves the others free.
    expect(numberOf(applied(familyFull, add(null, "kids", "PG")), newId)).toBe(
      1,
    );
    expect(
      numberOf(applied(familyFull, add(null, "teen", "TV-14")), newId),
    ).toBe(67);
    expect(LineupEdits.firstFreeCustom(teenFull, "teen", catalog)).toBeNull();
    expect(LineupEdits.firstFreeCustom(teenFull, "family", catalog)).toBe(34);
  });

  it("replaceMovesAChannelBetweenTiersByNumber", () => {
    const lineup = lineupOf(custom("mine", 40), custom("other", 67));
    const toTeens = replaceCustomEdit({
      id: mine,
      rules: rulesOf("TV-14"),
      number: null,
      band: "teen",
    });
    const toKids = replaceCustomEdit({
      id: mine,
      rules: rulesOf("PG"),
      number: 3,
      band: "kids",
    });
    const toGrownUp = replaceCustomEdit({
      id: mine,
      rules: rulesOf("PG"),
      number: null,
      band: null,
    });
    expect(numberOf(applied(lineup, toTeens), mine)).toBe(68);
    expect(isKidChannel(byId(applied(lineup, toKids), mine))).toBe(true);
    // Off the family tiers it takes the first free grown-up number, never a young one it already holds.
    expect(numberOf(applied(lineup, toGrownUp), mine)).toBe(600);
  });

  it("replaceWithNoNumberKeepsANumberAlreadyInTheTier", () => {
    const lineup = lineupOf(custom("mine", 70), custom("kid", 40));
    const same = replaceCustomEdit({
      id: mine,
      rules: rulesOf("PG"),
      number: null,
      band: "teen",
    });
    expect(numberOf(applied(lineup, same), mine)).toBe(70);
  });

  it("replaceToANumberOutsideTheTierIsRefused", () => {
    const lineup = lineupOf(custom("mine", 40));
    expect(
      refusal(
        lineup,
        replaceCustomEdit({
          id: mine,
          rules: rulesOf("TV-14"),
          number: 50,
          band: "teen",
        }),
      ),
    ).toEqual({ kind: "outsideBand", band: "teen" });
    expect(
      refusal(
        lineupOf(custom("mine", 700), ...filling("teen")),
        replaceCustomEdit({
          id: mine,
          rules: rulesOf("TV-14"),
          number: null,
          band: "teen",
        }),
      ),
    ).toEqual({ kind: "noFreeNumber" });
  });

  it("aGrownUpBandIsNotAYoungOne", () => {
    expect(() => add(700, "general", null)).toThrow(RangeError);
    expect(() =>
      replaceCustomEdit({
        id: mine,
        rules: rulesOf(null),
        number: null,
        band: "drama",
      }),
    ).toThrow(RangeError);
  });

  // Not in Fire's test: an edit object built by hand (not through the factory) cannot skip the young-band check.
  it("a hand-built edit with a grown-up band is refused at apply too", () => {
    const lineup = lineupOf(custom("mine", 40));
    const bad = { ...add(700, null, null), band: "general" as Band };
    expect(() => apply(lineup, bad)).toThrow(RangeError);
    const badReplace = {
      ...replaceCustomEdit({
        id: mine,
        rules: rulesOf("PG"),
        number: null,
        band: null,
      }),
      band: "drama" as Band,
    };
    expect(() => apply(lineup, badReplace)).toThrow(RangeError);
  });

  it("aKidsOrTeensChannelIsNotAKidChannelButTheTotsOneIs", () => {
    const lineup = lineupOf(custom("a", 700));
    expect(
      isKidChannel(byId(applied(lineup, add(40, "family", "PG")), newId)),
    ).toBe(false);
    expect(
      isKidChannel(byId(applied(lineup, add(80, "teen", "TV-14")), newId)),
    ).toBe(false);
    expect(
      isKidChannel(byId(applied(lineup, add(5, "kids", "PG")), newId)),
    ).toBe(true);
  });
});
