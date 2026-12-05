// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { scheduleItemGroupId } from "../../../../model/types";
import { Library, channel } from "../../../../testing/curationFixtures";
import type { Theme } from "../../theme";
import { Curation, type CuratedPool } from "../curation";

// Ported from SunriseStudioTest.kt (#1032): "Sunrise Productions" is not the anime studio; "Sunrise" in any case and its legal
// name still are.

const titles = (pool: CuratedPool | undefined) =>
  new Set((pool?.items ?? []).map(scheduleItemGroupId));

describe("the Sunrise studio", () => {
  it("aStudioThatOnlyStartsWithSunriseIsNotAnimeEvidence", () => {
    const lib = new Library();
    const lookalike = lib.film({
      genres: ["Animation"],
      studios: ["Sunrise Productions", "Studio A"],
    });
    const anime = ["Sunrise", "SUNRISE", "Sunrise Inc.", "Sunrise Inc"].map(
      (studio) => lib.film({ genres: ["Animation"], studios: [studio] }),
    );
    const all = lib.itemsOf([lookalike, ...anime]);
    const family = channel("ch-f", 200, ["Animation"], all);
    const theme: Theme = {
      anchors: [],
      themeStudios: [],
      format: null,
      animeOnly: true,
    };
    const animeOnly = channel("ch-x", 300, ["Animation"], all, { theme });
    const snap = lib.snapshot();
    expect(titles(Curation.pools(snap, [family]).get(family.id))).toEqual(
      new Set([lookalike]),
    );
    expect(titles(Curation.pools(snap, [animeOnly]).get(animeOnly.id))).toEqual(
      new Set(anime),
    );
  });
});
