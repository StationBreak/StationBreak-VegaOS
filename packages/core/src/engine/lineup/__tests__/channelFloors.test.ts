// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId, type ChannelId } from "../../../model/channelId";
import { withAdultMark } from "../../../rules/adultMark";
import { AFTER_HOURS_KEY } from "../../../rules/adultMark";
import type { ChannelRules } from "../../../rules/types";
import { recipeOf, testCatalog } from "../../../testing/catalogFixtures";
import { Src, rules } from "../../../testing/snapshots";
import { ChannelFloors } from "../channelFloors";
import {
  createLineupChannel,
  customSource,
  leftoversSource,
  LineupIds,
  starterSource,
  unusableSource,
  type LineupChannel,
} from "../lineup";
import { BAND_NUMBERS, type Band } from "../recipe";
import { StarterCatalog } from "../starterCatalog";

// Ported from BandFloorsTest.kt (#1097), the ChannelFloors part only: the classification table, the Kids band and the After
// Hours rows. The number paths (`LineupEdits`' BelowBand refusal) and the stored move (`FloorMigration`, `MovedNotice`) are
// the planner and edits port.

const kidKey = [...StarterCatalog.EVER_KID_SAFE_KEYS][0] as string;
const catalog = testCatalog(
  [recipeOf("western", 310), recipeOf("family", 40), recipeOf("teen", 70)],
  { retiredNumbers: new Set([100, 601]) },
);

const rulesOf = (max: string | null = null): ChannelRules =>
  rules([Src.genre("drama")], { maxRating: max });

function channel(
  id: ChannelId,
  defaultNumber: number | null,
  numberOverride: number | null,
  source: LineupChannel["source"],
): LineupChannel {
  return createLineupChannel({
    id,
    defaultNumber,
    numberOverride,
    nameOverride: null,
    state: "on",
    source,
    onSinceMs: 5n,
  });
}

const custom = (
  name: string,
  number: number | null,
  ceiling: string | null = null,
  r: ChannelRules = rulesOf(ceiling),
) => channel(channelId(`custom:${name}`), null, number, customSource(r));

const starter = (
  key: string,
  def: number | null,
  override: number | null = null,
) =>
  channel(
    LineupIds.starter(key),
    def,
    override,
    starterSource({ recipeKey: key, edited: false, rules: rulesOf() }),
  );

const leftovers = (key: string, def: number) =>
  channel(
    LineupIds.leftovers(key),
    def,
    null,
    leftoversSource({ recipeKey: key, maxRating: null }),
  );

const retiredCustom = (id: string, def: number | null) =>
  channel(channelId(id), def, null, customSource(rulesOf()));

describe("ChannelFloors", () => {
  it("theFloorOfEachKindOfChannel", () => {
    const adultCopy = custom(
      "copy",
      600,
      "PG",
      withAdultMark(rulesOf("PG"), true),
    );
    const table: readonly (readonly [LineupChannel, Band])[] = [
      [starter(kidKey, 5), "kids"],
      [custom("kid", 12), "kids"],
      [custom("none", 600), "general"],
      [custom("pg", 600, "PG"), "family"],
      [custom("g", 600, "G"), "family"],
      [custom("pg13", 600, "PG-13"), "teen"],
      [custom("tv14", 600, "TV-14"), "teen"],
      [custom("r", 600, "R"), "general"],
      [adultCopy, "general"],
      [starter(AFTER_HOURS_KEY, 504), "general"],
      [starter("family", 40), "family"],
      [starter("teen", 70), "teen"],
      [starter("western", 310), "general"],
      [leftovers("a", 66), "family"],
      [leftovers("b", 99), "teen"],
      [leftovers("c", 199), "general"],
      [retiredCustom("starter:gone", 40), "family"],
    ];
    for (const [c, band] of table) {
      expect({ id: c.id.value, band: ChannelFloors.needs(c, catalog) }).toEqual(
        {
          id: c.id.value,
          band,
        },
      );
      expect({ id: c.id.value, floor: ChannelFloors.of(c, catalog) }).toEqual({
        id: c.id.value,
        floor: BAND_NUMBERS[band].first,
      });
    }
  });

  it("adult stays adult wherever it is numbered, a kid-band number included", () => {
    expect(
      ChannelFloors.needs(
        custom("copy", 12, null, withAdultMark(rulesOf(), true)),
        catalog,
      ),
    ).toBe("general");
    expect(ChannelFloors.needs(starter(AFTER_HOURS_KEY, 5), catalog)).toBe(
      "general",
    );
    // An edited After Hours is still After Hours (by key, edited or not); a custom copy without the mark is not.
    const edited = channel(
      LineupIds.starter(AFTER_HOURS_KEY),
      504,
      null,
      starterSource({
        recipeKey: AFTER_HOURS_KEY,
        edited: true,
        rules: rulesOf(),
      }),
    );
    expect(ChannelFloors.needs(edited, catalog)).toBe("general");
  });

  it("an ever-kid-safe key is a kid channel and floors at 1, whatever its number", () => {
    expect(ChannelFloors.needs(starter(kidKey, 640), catalog)).toBe("kids");
    expect(
      ChannelFloors.needs(retiredCustom(`starter:${kidKey}`, 150), catalog),
    ).toBe("kids");
  });

  it("a former-kid Family key is not a kid channel: its floor is its recipe's band", () => {
    const key = [...StarterCatalog.KIDS_KEYS_NOW_FAMILY][0] as string;
    const recipe = StarterCatalog.recipes.find((r) => r.key === key);
    expect(recipe).toBeDefined();
    expect(ChannelFloors.needs(starter(key, 640), StarterCatalog)).toBe(
      "family",
    );
  });

  it("a custom channel's floor follows its own stored ceiling, not its number", () => {
    for (const number of [12, 40, 80, 150, null]) {
      if (number === 12) continue; // the Kids band is a kid channel by number
      expect(ChannelFloors.needs(custom("x", number, "PG"), catalog)).toBe(
        "family",
      );
      expect(ChannelFloors.needs(custom("x", number, "TV-14"), catalog)).toBe(
        "teen",
      );
      expect(ChannelFloors.needs(custom("x", number, "R"), catalog)).toBe(
        "general",
      );
      expect(ChannelFloors.needs(custom("x", number, null), catalog)).toBe(
        "general",
      );
    }
  });

  // A starter with no default number (its band was full at the first choice) is placed by its recipe's band, a leftovers
  // channel by its catalog number, a retired one by its default number, then General.
  it("a numberless starter is held to its recipe's band floor", () => {
    expect(ChannelFloors.needs(starter("family", null), catalog)).toBe(
      "family",
    );
    expect(ChannelFloors.needs(starter("teen", null), catalog)).toBe("teen");
    expect(ChannelFloors.of(starter("family", null), catalog)).toBe(34);
    expect(ChannelFloors.of(starter("teen", null), catalog)).toBe(67);
    expect(ChannelFloors.needs(starter("western", null), catalog)).toBe(
      "general",
    );
  });

  it("a built-in channel's floor does not move with the number it holds", () => {
    expect(ChannelFloors.needs(starter("family", 40, 700), catalog)).toBe(
      "family",
    );
    expect(ChannelFloors.needs(starter("teen", 70, 40), catalog)).toBe("teen");
    expect(ChannelFloors.needs(starter("western", 310, 5), catalog)).toBe(
      "kids",
    );
  });

  it("a leftovers channel in the catalog takes its catalog number's band, not its stored default", () => {
    // `odds` is 199 in the catalog; `kids-odds` 33.
    expect(ChannelFloors.needs(leftovers("odds", 50), catalog)).toBe("general");
    expect(ChannelFloors.needs(leftovers("kids-odds", 150), catalog)).toBe(
      "kids",
    );
  });

  it("a retired built-in with no default number falls back to General", () => {
    expect(
      ChannelFloors.needs(retiredCustom("leftovers:gone", null), catalog),
    ).toBe("general");
    expect(
      ChannelFloors.needs(retiredCustom("leftovers:gone", 70), catalog),
    ).toBe("teen");
    expect(
      ChannelFloors.needs(retiredCustom("starter:gone", 250), catalog),
    ).toBe("general");
  });

  it("an unusable channel needs General, a kid-band number included only by number", () => {
    const at = (n: number) =>
      channel(channelId("custom:u"), null, n, unusableSource("{}"));
    expect(ChannelFloors.needs(at(150), catalog)).toBe("general");
    expect(ChannelFloors.needs(at(50), catalog)).toBe("general");
    // By the number alone, as `isKidChannel` reads it, whatever the source.
    expect(ChannelFloors.needs(at(10), catalog)).toBe("kids");
  });

  // Fire's behaviour, pinned: a retired After Hours copy (custom, `starter:after-hours`, no adult mark) is no After Hours
  // starter and no adult copy, so it is a built-in placed by its default number's band, else General.
  it("a retired After Hours copy without the adult mark floors by its default number", () => {
    const retired = (n: number | null) =>
      retiredCustom(`starter:${AFTER_HOURS_KEY}`, n);
    expect(ChannelFloors.needs(retired(504), catalog)).toBe("general");
    expect(ChannelFloors.needs(retired(null), catalog)).toBe("general");
    expect(ChannelFloors.needs(retired(40), catalog)).toBe("family");
    // With the mark it is adult wherever it is numbered.
    const marked = channel(
      channelId(`starter:${AFTER_HOURS_KEY}`),
      40,
      null,
      customSource(withAdultMark(rulesOf(), true)),
    );
    expect(ChannelFloors.needs(marked, catalog)).toBe("general");
  });
});
