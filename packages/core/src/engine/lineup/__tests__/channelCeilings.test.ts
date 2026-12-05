// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId, type ChannelId } from "../../../model/channelId";
import { recipeOf, testCatalog } from "../../../testing/catalogFixtures";
import { Src, rules } from "../../../testing/snapshots";
import { ChannelCeilings } from "../channelCeilings";
import { Ceilings } from "../channelDays";
import {
  createLineupChannel,
  customSource,
  leftoversSource,
  LineupIds,
  starterSource,
  type LineupChannel,
} from "../lineup";
import { recipeKeyOf } from "../kidStatus";
import { ratingRank } from "../../../rules/rating";
import { StarterCatalog } from "../starterCatalog";

// Ported from BandCapTest.kt (#1078, #1088) and the ChannelCeilings cases of RetiredKidHoldTest.kt (#1052): the band cap of
// a built-in channel numbered in the Family or Teen band, as every reader takes it from `ChannelCeilings.of`. The planner
// half of BandCapTest (the scored pool of a starter moved into a band) needs `PlannerSelection.curationOf` and comes with the
// curation port.
//
// ONE DIVERGENCE, STRICTER THAN THE REFERENCE, KEPT ON PURPOSE: the reference gives a viewer's own custom channel no hidden
// cap, because its `FloorMigration` moves a custom channel with a ceiling above its band up to a band that fits it. That
// migration is not ported yet (the planner and edits PR), so the day build's `Ceilings` still holds a custom channel numbered
// 34 to 99 to PG (`channelDays.ts`, `isPgCapped`). `ChannelCeilings.of` is the reference's, exactly; `Ceilings.of` is it
// plus that narrowing. Both are pinned here, and the second is dropped with the divergence when the migration lands.

const catalog = testCatalog([recipeOf("alpha", 310)]);

function channel(
  id: ChannelId,
  number: number | null,
  source: LineupChannel["source"],
): LineupChannel {
  return createLineupChannel({
    id,
    defaultNumber: null,
    numberOverride: number,
    nameOverride: null,
    state: "on",
    source,
    onSinceMs: 0n,
  });
}

// A retired recipe's channel: Custom, but with a `starter:` or `leftovers:` ID.
function retired(
  id: string,
  number: number | null,
  maxRating: string | null = null,
): LineupChannel {
  return channel(
    channelId(id),
    number,
    customSource(rules([Src.genre("x")], { maxRating })),
  );
}

function starter(
  key: string,
  number: number | null,
  maxRating: string | null,
  edited = false,
): LineupChannel {
  return channel(
    LineupIds.starter(key),
    number,
    starterSource({
      recipeKey: key,
      edited,
      rules: rules([Src.genre("x")], { maxRating }),
    }),
  );
}

function leftovers(
  key: string,
  number: number | null,
  maxRating: string | null,
): LineupChannel {
  return channel(
    LineupIds.leftovers(key),
    number,
    leftoversSource({ recipeKey: key, maxRating }),
  );
}

const of = (c: LineupChannel) => ChannelCeilings.of(c, catalog);

describe("the band cap of a built-in channel", () => {
  it("aRetiredRecipesChannelKeepsTheBandCapOfABuiltInOne", () => {
    for (const id of ["starter:old-grown-up", "leftovers:old-odds"]) {
      expect({ id, got: of(retired(id, 50)) }).toEqual({ id, got: "PG" });
      expect({ id, got: of(retired(id, 80)) }).toEqual({ id, got: "TV-14" });
      expect({ id, got: of(retired(id, 50, "R")) }).toEqual({ id, got: "PG" });
      expect({ id, got: of(retired(id, 80, "G")) }).toEqual({ id, got: "G" });
      expect({ id, got: of(retired(id, 150)) }).toEqual({ id, got: null });
    }
  });

  it("a starter and a leftovers channel numbered in a young band are capped too", () => {
    // Unedited grown-up starter with no ceiling of its own, moved by the viewer into each band.
    expect(of(starter("alpha", 34, null))).toBe("PG");
    expect(of(starter("alpha", 66, null))).toBe("PG");
    expect(of(starter("alpha", 67, null))).toBe("TV-14");
    expect(of(starter("alpha", 99, null))).toBe("TV-14");
    expect(of(starter("alpha", 100, null))).toBeNull();
    expect(of(starter("alpha", null, null))).toBeNull();
    // Above the cap becomes the cap; at or below it is kept; null (no ceiling) is not at most the cap, so it becomes the cap.
    expect(of(starter("alpha", 50, "R"))).toBe("PG");
    expect(of(starter("alpha", 50, "TV-14"))).toBe("PG");
    expect(of(starter("alpha", 50, "G"))).toBe("G");
    expect(of(starter("alpha", 80, "R"))).toBe("TV-14");
    expect(of(starter("alpha", 80, "PG-13"))).toBe("PG-13");
    expect(of(starter("alpha", 80, "TV-Y7"))).toBe("TV-Y7");
    // A leftovers channel whose key is in the catalog takes the catalog's ceiling (null), then the cap.
    expect(of(leftovers("odds", 50, "G"))).toBe("PG");
    expect(of(leftovers("odds", 80, null))).toBe("TV-14");
    expect(of(leftovers("odds", 199, null))).toBeNull();
    // The cap is the Kids band's for a leftovers channel at 33 as for any kid channel.
    expect(of(leftovers("kids-odds", 33, null))).toBe("PG");
  });

  it("the boundaries of the bands are exact", () => {
    const at = (n: number) => of(starter("alpha", n, null));
    expect([at(33), at(34), at(66), at(67), at(99), at(100)]).toEqual([
      "PG",
      "PG",
      "PG",
      "TV-14",
      "TV-14",
      null,
    ]);
  });

  // The reference's expectations, exactly (BandCapTest.aViewersOwnCustomChannelKeepsNoHiddenCap).
  it("aViewersOwnCustomChannelKeepsNoHiddenCap (ChannelCeilings, as the reference)", () => {
    expect(of(retired("custom:mine", 50))).toBeNull();
    expect(of(retired("custom:mine", 80, "R"))).toBe("R");
    expect(of(retired("custom:mine", 150, "R"))).toBe("R");
  });

  // The divergence: what the day build schedules. Stricter than the reference, never looser.
  it("the scheduled ceiling of a viewer's own custom channel at 34 to 99 is held to PG until the floor migration is ported", () => {
    const ceilings = new Ceilings(catalog);
    expect(ceilings.of(retired("custom:mine", 50))).toBe("PG");
    expect(ceilings.of(retired("custom:mine", 80, "R"))).toBe("PG");
    expect(ceilings.of(retired("custom:mine", 80, "G"))).toBe("G");
    expect(ceilings.of(retired("custom:mine", 150, "R"))).toBe("R");
    expect(ceilings.of(retired("custom:mine", 150))).toBeNull();
  });

  it("the scheduled ceiling is never looser than the reference's, and differs only for a viewer's own custom channel at 34 to 99", () => {
    const ceilings = new Ceilings(catalog);
    const numbers = [null, 1, 20, 33, 34, 50, 66, 67, 80, 99, 100, 150, 640];
    const stored = [null, "G", "PG", "PG-13", "TV-14", "R"];
    for (const number of numbers) {
      for (const max of stored) {
        const channels = [
          retired("custom:mine", number, max),
          retired("starter:gone", number, max),
          retired("leftovers:gone", number, max),
          starter("alpha", number, max),
          starter("alpha", number, max, true),
          leftovers("odds", number, max),
        ];
        for (const c of channels) {
          const ref = of(c);
          const now = ceilings.of(c);
          const label = { id: c.id.value, number, max };
          // Never looser: `ref` null is no ceiling (anything is at most that).
          const looser =
            ref !== null &&
            (now === null ||
              (ratingRank(ref) !== null &&
                (ratingRank(now) === null ||
                  (ratingRank(now) as number) > (ratingRank(ref) as number))));
          expect({ ...label, looser }).toEqual({ ...label, looser: false });
          const ownInYoung =
            c.source.kind === "custom" &&
            number !== null &&
            number >= 34 &&
            number <= 99;
          if (!ownInYoung)
            expect({ ...label, now }).toEqual({ ...label, now: ref });
        }
      }
    }
  });

  it("an unusable channel has no ceiling and no cap", () => {
    const unusable = channel(channelId("starter:alpha"), 50, {
      kind: "unusable",
      rawJson: "{}",
    });
    expect(of(unusable)).toBeNull();
  });

  it("the Ceilings class of the day build reads ChannelCeilings", () => {
    const c = starter("alpha", 80, null);
    expect(new Ceilings(catalog).of(c)).toBe(of(c));
    expect(new Ceilings(catalog).of(retired("starter:gone", 50, "R"))).toBe(
      "PG",
    );
  });
});

describe("a retired former-kid Family key keeps its PG cap (#1052)", () => {
  it("aRetiredFormerKidFamilyKeyKeepsItsPgCapWhateverItStored", () => {
    const keys = StarterCatalog.KIDS_KEYS_NOW_FAMILY;
    expect(keys.size).toBeGreaterThan(0);
    for (const key of keys) {
      for (const number of [150, 640]) {
        for (const stored of [null, "R", "TV-MA"]) {
          const c = channel(
            LineupIds.starter(key),
            number,
            customSource(
              rules([Src.genre("Animation")], { maxRating: stored }),
            ),
          );
          expect({
            key,
            number,
            stored,
            got: ChannelCeilings.of(c, StarterCatalog),
          }).toEqual({
            key,
            number,
            stored,
            got: "PG",
          });
        }
      }
    }
  });

  it("aRetiredGrownUpKeyAndAViewersOwnChannelKeepTheirStoredCeiling", () => {
    for (const id of [LineupIds.starter("alpha"), channelId("custom:x")]) {
      const c = channel(
        id,
        150,
        customSource(rules([Src.genre("Drama")], { maxRating: "R" })),
      );
      expect({
        id: id.value,
        got: ChannelCeilings.of(c, StarterCatalog),
      }).toEqual({
        id: id.value,
        got: "R",
      });
    }
  });

  it("recipeKey reads the key from the source or the ID and nothing for a viewer's channel", () => {
    const own = (id: ChannelId) =>
      channel(id, 150, customSource(rules([Src.genre("Animation")])));
    expect(recipeKeyOf(starter("lights-out", 44, "PG"))).toBe("lights-out");
    expect(recipeKeyOf(leftovers("kids-odds-and-ends", 44, "PG"))).toBe(
      "kids-odds-and-ends",
    );
    expect(recipeKeyOf(own(LineupIds.starter("lights-out")))).toBe(
      "lights-out",
    );
    expect(recipeKeyOf(own(LineupIds.leftovers("odds")))).toBe("odds");
    expect(recipeKeyOf(own(channelId("custom:x")))).toBeNull();
  });
});

// The PG cap of an ever-kid-safe key comes before the band cap: a former-kid Family key in the Teen band is PG, not TV-14, and
// outside every band it is PG too. Both readers (`ChannelCeilings.of`, the day build's `Ceilings.of`) agree here.
describe("a former-kid Family key is held to PG whatever its number, edit or stored ceiling", () => {
  const numbers = [null, 36, 67, 80, 99, 100, 150, 640];
  const stored = [null, "R", "TV-MA"];
  const readers: readonly (readonly [
    string,
    (c: LineupChannel) => string | null,
  ])[] = [
    ["ChannelCeilings.of", (c) => ChannelCeilings.of(c, StarterCatalog)],
    ["Ceilings.of", (c) => new Ceilings(StarterCatalog).of(c)],
  ];

  it.each(readers)("%s", (_name, read) => {
    const keys = [...StarterCatalog.KIDS_KEYS_NOW_FAMILY];
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      for (const number of numbers) {
        for (const max of stored) {
          const channels: readonly (readonly [string, LineupChannel])[] = [
            ["starter", starter(key, number, max)],
            ["edited starter", starter(key, number, max, true)],
            [
              "retired custom",
              channel(
                LineupIds.starter(key),
                number,
                customSource(rules([Src.genre("x")], { maxRating: max })),
              ),
            ],
          ];
          for (const [kind, c] of channels) {
            const label = { key, kind, number, max };
            expect({ ...label, got: read(c) }).toEqual({ ...label, got: "PG" });
          }
        }
      }
    }
  });

  it("a ceiling at or below PG is kept, not raised", () => {
    const key = [...StarterCatalog.KIDS_KEYS_NOW_FAMILY][0] as string;
    for (const number of [null, 80, 150]) {
      expect(
        ChannelCeilings.of(starter(key, number, "G", true), StarterCatalog),
      ).toBe("G");
    }
  });
});
