// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId } from "../../../model/channelId";
import { recipeOf, testCatalog } from "../../../testing/catalogFixtures";
import { Src, rules } from "../../../testing/snapshots";
import { FreeNumbers, MAX_NUMBER } from "../freeNumbers";
import {
  createLineupChannel,
  customSource,
  leftoversSource,
  LineupIds,
  starterSource,
  type LineupChannel,
} from "../lineup";

// The one free-number rule (`FreeNumbers` of LineupEdits.kt, #1108): a number is free when no channel holds it as a default or an
// override and the catalog has not retired it.

const catalog = testCatalog([recipeOf("a", 310), recipeOf("fam", 40)], {
  retiredNumbers: new Set([101, 35]),
});
const r = rules([Src.genre("x")]);

const make = (
  id: ReturnType<typeof channelId>,
  def: number | null,
  over: number | null,
  source: LineupChannel["source"],
) =>
  createLineupChannel({
    id,
    defaultNumber: def,
    numberOverride: over,
    nameOverride: null,
    state: "shelf",
    source,
    onSinceMs: 0n,
  });

describe("FreeNumbers", () => {
  it("usedBy reads defaults and overrides", () => {
    const a = make(channelId("custom:a"), 5, 6, customSource(r));
    const b = make(channelId("custom:b"), null, 7, customSource(r));
    const c = make(channelId("custom:c"), 8, null, customSource(r));
    expect(FreeNumbers.usedBy([a, b, c])).toEqual(new Set([5, 6, 7, 8]));
  });

  it("free skips the used and the retired, in order", () => {
    const got = [
      ...FreeNumbers.free([100, 101, 102, 103], new Set([102]), catalog),
    ];
    expect(got).toEqual([100, 103]);
  });

  it("lowest: own band first, then anywhere from 100 for a grown-up channel", () => {
    const starter = make(
      LineupIds.starter("fam"),
      null,
      null,
      starterSource({ recipeKey: "fam", edited: false, rules: r }),
    );
    // The Family band is 34 to 66: 34 is free, 35 is retired.
    expect(FreeNumbers.lowest([], starter, false, catalog)).toBe(34);
    const held = [34, 36].map((n, i) =>
      make(channelId(`custom:h${i}`), null, n, customSource(r)),
    );
    expect(FreeNumbers.lowest(held, starter, false, catalog)).toBe(37);
    const leftovers = make(
      LineupIds.leftovers("odds"),
      null,
      null,
      leftoversSource({ recipeKey: "odds", maxRating: null }),
    );
    // A leftovers channel looks in General (100-199), 100 free, 101 retired.
    expect(FreeNumbers.lowest([], leftovers, false, catalog)).toBe(100);
  });

  it("lowest: a kid channel looks in the Kids band only", () => {
    const c = make(channelId("custom:k"), null, null, customSource(r));
    const full = Array.from({ length: 33 }, (_, i) =>
      make(channelId(`custom:f${i}`), null, i + 1, customSource(r)),
    );
    expect(FreeNumbers.lowest([], c, true, catalog)).toBe(1);
    expect(FreeNumbers.lowest(full, c, true, catalog)).toBeNull();
  });

  it("MAX_NUMBER is 999", () => {
    expect(MAX_NUMBER).toBe(999);
  });
});
