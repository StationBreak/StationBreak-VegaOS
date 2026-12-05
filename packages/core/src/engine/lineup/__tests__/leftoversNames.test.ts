// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { StarterCatalog } from "../starterCatalog";

// Ported from LeftoversNamesTest.kt. Catalog 15 (#1103): the three young leftovers channels take the band names; keys, numbers and
// ceilings stay.
describe("the young leftovers channels", () => {
  it("theYoungLeftoversTakeTheBandNamesAndKeepTheirKeysNumbersAndCeilings", () => {
    const shipped = StarterCatalog.leftovers
      .slice(0, 3)
      .map((l) => [l.key, l.name, String(l.number), l.maxRating]);
    expect(shipped).toEqual([
      ["kids-odds-and-ends", "Tots' Odds & Ends", "33", "PG"],
      ["family-odds-and-ends", "Kids' Odds & Ends", "66", "PG"],
      ["teen-odds-and-ends", "Teens' Odds & Ends", "99", "TV-14"],
    ]);
  });
});
