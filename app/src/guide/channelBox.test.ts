import { StarterCatalog } from "@stationbreak/core/src/engine/lineup/starterCatalog";
import type { LineupChannel } from "@stationbreak/core/src/engine/lineup/lineup";
import {
  channelIdentityOf,
  channelTagsOf,
  minutesUntil,
  onNowNextLine,
  onNowText,
  PLAYS_LEFTOVERS,
  tagLineOf,
  type ChannelIdentity,
} from "./channelBox";
import { wordsOf } from "./guideDetails";
import { buildGuideModel } from "./guideModel";
import { BREAK_SPEC, dayOf, inputOf, MIN, T0 } from "./testFixtures";

// Ported from the reference's ChannelBoxTextTest.kt (`playsLine` is in channelSheetText.test.ts).

const starter = (over: Partial<ChannelIdentity> = {}): ChannelIdentity => ({
  kind: "starter",
  kid: false,
  ceiling: null,
  personality: "Comfort comedies, all day.",
  ...over,
});
const clock = (ms: number) => `t+${(ms - T0) / MIN}`;

describe("tagLineOf", () => {
  it("is a starter's personality, without quotation marks", () => {
    expect(tagLineOf(starter({ personality: " “Westerns.” " }))).toEqual({
      text: "Westerns.",
      personality: true,
    });
  });

  it("is the sheet's words for a leftovers channel", () => {
    expect(
      tagLineOf({
        kind: "leftovers",
        kid: false,
        ceiling: null,
        personality: null,
      }),
    ).toEqual({ text: PLAYS_LEFTOVERS, personality: false });
  });

  it("is what the channel plays for one with no personality", () => {
    expect(
      tagLineOf(starter({ personality: null }), "Genres: Western"),
    ).toEqual({ text: "Genres: Western", personality: false });
    expect(tagLineOf(starter(), "Genres: Western")?.personality).toBe(true);
  });

  it("is null when there is nothing to say", () => {
    expect(
      tagLineOf({
        kind: "custom",
        kid: false,
        ceiling: null,
        personality: null,
      }),
    ).toBeNull();
    expect(tagLineOf(starter({ personality: ' "" ' }))).toBeNull();
  });
});

describe("channelTagsOf", () => {
  it("leads a kids channel with its ceiling, then the kind", () => {
    expect(channelTagsOf(starter({ kid: true, ceiling: "PG" }))).toEqual([
      "TOTS · UP TO PG",
      "BUILT-IN",
    ]);
    expect(channelTagsOf(starter({ kid: true }))).toEqual(["TOTS", "BUILT-IN"]);
  });

  it("names the kind of a grown-up channel only", () => {
    expect(channelTagsOf(starter())).toEqual(["BUILT-IN"]);
    expect(
      channelTagsOf({
        kind: "custom",
        kid: false,
        ceiling: null,
        personality: null,
      }),
    ).toEqual(["CUSTOM"]);
    expect(
      channelTagsOf({
        kind: "leftovers",
        kid: false,
        ceiling: null,
        personality: null,
      }),
    ).toEqual(["LEFTOVERS"]);
  });
});

describe("minutesUntil", () => {
  it("cuts both ends to the minute, at least 1 until the end, then 0", () => {
    expect(minutesUntil(T0 + 22 * MIN + 40_000, T0 + 59_000)).toBe(22);
    expect(minutesUntil(T0 + 10_000, T0)).toBe(1);
    expect(minutesUntil(T0, T0)).toBe(0);
  });
});

describe("onNowNextLine", () => {
  const row = (specs: Parameters<typeof dayOf>[1]) =>
    buildGuideModel(inputOf([dayOf(7, specs)])).rows[0].cells;

  it("says what is on, the minutes left and what is next", () => {
    const line = onNowNextLine(
      row([
        [0, 30, "a"],
        [30, 60, "b"],
      ]),
      T0 + 10 * MIN,
      clock,
    );
    expect(line).not.toBeNull();
    expect(onNowText(line!)).toBe(
      "On now: Title a · 20 min left · Next: Title b at t+30",
    );
  });

  it("passes over breaks for Next and words slates, breaks and gone items as the grid does", () => {
    const cells = row([
      [0, 30, BREAK_SPEC],
      [30, 35, BREAK_SPEC],
      [35, 60, null],
      [60, 90, "gone"],
    ]);
    expect(onNowNextLine(cells, T0 + 10 * MIN, clock)).toEqual({
      onNow: "On now: Station break",
      minutesLeft: "20 min left",
      next: "Next: Off the air at t+35",
    });
    expect(onNowNextLine(cells, T0 + 40 * MIN, clock)?.next).toBe(
      "Next: Removed at t+60",
    );
  });

  it("with the earlier words (the panel wording switches off) it says Off air and Unavailable as before", () => {
    const cells = row([
      [0, 30, BREAK_SPEC],
      [30, 35, BREAK_SPEC],
      [35, 60, null],
      [60, 90, "gone"],
    ]);
    const old = wordsOf({
      slotLikeFire: true,
      noEndedStatus: true,
      removedWord: false,
      offTheAirWord: false,
    });
    expect(onNowNextLine(cells, T0 + 10 * MIN, clock, old)?.next).toBe(
      "Next: Off air at t+35",
    );
    expect(onNowNextLine(cells, T0 + 40 * MIN, clock, old)?.next).toBe(
      "Next: Unavailable at t+60",
    );
  });

  it("leaves Next out when nothing follows, and is null when nothing airs", () => {
    const cells = row([[0, 30, "a"]]);
    expect(onNowNextLine(cells, T0 + 10 * MIN, clock)?.next).toBeNull();
    expect(onNowNextLine(cells, T0 + 40 * MIN, clock)).toBeNull();
  });
});

describe("channelIdentityOf", () => {
  const channel = (source: LineupChannel["source"], number: number) =>
    ({
      id: { idKind: "ChannelId", value: "ch" },
      defaultNumber: number,
      numberOverride: null,
      source,
    }) as unknown as LineupChannel;

  it("reads a starter's personality, kids band and ceiling from the catalog", () => {
    const kidRecipe = StarterCatalog.recipes.find((r) => r.band === "kids")!;
    const identity = channelIdentityOf(
      channel(
        {
          kind: "starter",
          recipeKey: kidRecipe.key,
        } as LineupChannel["source"],
        kidRecipe.number,
      ),
      StarterCatalog,
    );
    expect(identity).toEqual({
      kind: "starter",
      kid: true,
      ceiling: kidRecipe.maxRating,
      personality: kidRecipe.personality,
    });
  });

  it("tags the kid channels by key, the retired three included, and not an adult one", () => {
    const customOf = (key: string, number: number) => ({
      ...channel(
        {
          kind: "custom",
          rules: { maxRating: null },
        } as LineupChannel["source"],
        number,
      ),
      id: { idKind: "ChannelId", value: `starter:${key}` },
    });
    for (const [key, number] of [
      ["lights-out", 44],
      ["tall-tales-club", 72],
      ["tiny-chefs", 80],
    ] as const) {
      expect(
        channelIdentityOf(
          customOf(key, number) as LineupChannel,
          StarterCatalog,
        )?.kid,
      ).toBe(true);
    }
    const adult = StarterCatalog.recipes.find(
      (r) => r.band !== "kids" && r.number >= 50,
    )!;
    expect(
      channelIdentityOf(
        channel(
          { kind: "starter", recipeKey: adult.key } as LineupChannel["source"],
          adult.number,
        ),
        StarterCatalog,
      )?.kid,
    ).toBe(false);
  });

  it("gives a leftovers channel no personality and a custom one neither", () => {
    const left = StarterCatalog.leftovers[0];
    expect(
      channelIdentityOf(
        channel(
          { kind: "leftovers", recipeKey: left.key, maxRating: null },
          left.number,
        ),
        StarterCatalog,
      )?.personality,
    ).toBeNull();
    expect(
      channelIdentityOf(
        channel(
          {
            kind: "custom",
            rules: { maxRating: "R" },
          } as LineupChannel["source"],
          900,
        ),
        StarterCatalog,
      ),
    ).toEqual({ kind: "custom", kid: false, ceiling: "R", personality: null });
  });

  it("gives a viewer's own channel in a kids band the ceiling it airs under", () => {
    const identity = channelIdentityOf(
      channel(
        {
          kind: "custom",
          rules: { maxRating: "R" },
        } as LineupChannel["source"],
        5,
      ),
      StarterCatalog,
    )!;
    expect(channelTagsOf(identity)).toEqual(["TOTS · UP TO PG", "CUSTOM"]);
  });

  // Both differ from the recipe's own `maxRating`, so the recipe's alone would be wrong.
  it("gives an edited starter its own ceiling, and one moved into a kids band PG", () => {
    const recipe = StarterCatalog.recipes.find(
      (r) =>
        r.band !== "kids" &&
        r.number >= 100 &&
        r.maxRating !== "R" &&
        r.maxRating !== "PG",
    )!;
    const starter = (edited: boolean, number: number) =>
      channelIdentityOf(
        channel(
          {
            kind: "starter",
            recipeKey: recipe.key,
            edited,
            rules: { maxRating: "R" },
          } as LineupChannel["source"],
          number,
        ),
        StarterCatalog,
      )?.ceiling;
    expect(starter(true, recipe.number)).toBe("R");
    expect(starter(false, 40)).toBe("PG");
  });

  it("gives a retired leftovers key moved into the Family band PG", () => {
    expect(
      channelIdentityOf(
        channel({ kind: "leftovers", recipeKey: "gone", maxRating: "R" }, 40),
        StarterCatalog,
      )?.ceiling,
    ).toBe("PG");
  });
});
