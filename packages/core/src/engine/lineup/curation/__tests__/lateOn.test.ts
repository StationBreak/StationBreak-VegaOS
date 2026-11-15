// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { titleWeightOf } from "../../../../model/schedule";
import {
  scheduleItemGroupId,
  type CanonicalId,
  type ScheduleItem,
} from "../../../../model/types";
import { Library, channel, theme } from "../../../../testing/curationFixtures";
import type { Theme } from "../../theme";
import { Curation } from "../curation";
import type { LateOnPool } from "../lateOnPool";

// Ported from LateOnTest.kt: what a channel switched on after the basis airs until the boundary (`Curation.lateOn`).
describe("Curation.lateOn", () => {
  const titlesOf = (out: LateOnPool): Set<CanonicalId> =>
    new Set(out.items.map(scheduleItemGroupId));
  const idsOf = (items: readonly ScheduleItem[]): CanonicalId[] =>
    items.map((i) => i.id);
  const animeTheme: Theme = { ...theme(null), animeOnly: true };

  it("titlesNoBasisChannelHomesAreItsOwnAndTheRestAreGuests", () => {
    const lib = new Library();
    const homedElsewhere = lib.show(3, { genres: ["Drama"] });
    const free = lib.show(3, { genres: ["Western"] });
    const basis = channel(
      "ch-a",
      100,
      ["Drama"],
      lib.itemsOf([homedElsewhere]),
    );
    const late = channel(
      "ch-l",
      200,
      ["Drama", "Western"],
      lib.itemsOf([homedElsewhere, free]),
    );
    const snap = lib.snapshot();

    const out = Curation.lateOn(snap, late, Curation.homes(snap, [basis]));

    expect(idsOf(out.items)).toEqual(idsOf(late.pool));
    expect(out.homed).toEqual(new Set([free]));
    expect(titleWeightOf(out.weights, free)).toBe(2);
    expect(titleWeightOf(out.weights, homedElsewhere)).toBe(1);
  });

  it("aChannelWhoseEveryTitleIsHomedElsewhereIsNotEmpty", () => {
    const lib = new Library();
    const shows = [0, 1, 2].map(() => lib.show(2, { genres: ["Drama"] }));
    const basis = channel("ch-a", 100, ["Drama"], lib.itemsOf(shows));
    const late = channel("ch-l", 200, ["Drama"], lib.itemsOf(shows));
    const snap = lib.snapshot();

    const out = Curation.lateOn(snap, late, Curation.homes(snap, [basis]));

    expect(titlesOf(out)).toEqual(new Set(shows));
    expect(out.homed.size).toBe(0);
    for (const s of shows) expect(titleWeightOf(out.weights, s)).toBe(1);
  });

  it("withNoBasisEveryTitleIsItsOwn", () => {
    const lib = new Library();
    const shows = [0, 1].map(() => lib.show(2, { genres: ["Drama"] }));
    const late = channel("ch-l", 200, ["Drama"], lib.itemsOf(shows));

    const out = Curation.lateOn(lib.snapshot(), late, null);

    expect(out.homed).toEqual(new Set(shows));
    for (const s of shows) expect(titleWeightOf(out.weights, s)).toBe(2);
    expect(idsOf(out.items)).toEqual(idsOf(late.pool));
  });

  it("aKidTitleNeverGuestsOnAGrownUpChannelButDoesOnAKidChannel", () => {
    const lib = new Library();
    const kidShow = lib.show(2, { genres: ["Kids"], rating: "TV-Y" });
    const adultShow = lib.show(2, { genres: ["Drama"] });
    const kidBasis = channel("kid-a", 10, ["Kids"], lib.itemsOf([kidShow]), {
      kid: true,
    });
    const adultBasis = channel(
      "ch-a",
      100,
      ["Drama"],
      lib.itemsOf([adultShow]),
    );
    const snap = lib.snapshot();
    const homes = Curation.homes(snap, [kidBasis, adultBasis]);
    const both = lib.itemsOf([kidShow, adultShow]);

    const grownUp = Curation.lateOn(
      snap,
      channel("ch-l", 200, ["Drama"], both),
      homes,
    );
    expect(titlesOf(grownUp)).toEqual(new Set([adultShow]));

    const kid = Curation.lateOn(
      snap,
      channel("kid-l", 11, ["Kids"], both, { kid: true }),
      homes,
    );
    expect(titlesOf(kid)).toEqual(new Set([kidShow, adultShow]));
    expect(titleWeightOf(kid.weights, kidShow)).toBe(1);
  });

  it("theAnimeRuleHoldsForGuests", () => {
    const lib = new Library();
    const anime = lib.show(3, { genres: ["Anime", "Drama"] });
    const live = lib.show(3, { genres: ["Drama"] });
    const grownUpBasis = channel("ch-g", 200, ["Drama"], lib.itemsOf([live]));
    const animeBasis = channel("ch-x", 300, ["Anime"], lib.itemsOf([anime]), {
      theme: animeTheme,
    });
    const snap = lib.snapshot();
    const homes = Curation.homes(snap, [grownUpBasis, animeBasis]);
    const both = lib.itemsOf([anime, live]);

    const grownUp = Curation.lateOn(
      snap,
      channel("ch-l", 201, ["Drama"], both),
      homes,
    );
    expect(titlesOf(grownUp)).toEqual(new Set([live]));

    const onlyAnime = Curation.lateOn(
      snap,
      channel("ch-y", 301, ["Anime"], both, { theme: animeTheme }),
      homes,
    );
    expect(titlesOf(onlyAnime)).toEqual(new Set([anime]));
    expect(titleWeightOf(onlyAnime.weights, anime)).toBe(1);
  });

  it("theAnimeRuleHoldsForItsOwnTitlesToo", () => {
    const lib = new Library();
    const anime = lib.show(3, { genres: ["Anime", "Drama"] });
    const live = lib.show(3, { genres: ["Drama"] });
    const other = lib.show(3, { genres: ["Comedy"] });
    // The basis homes neither title, and has no anime-only channel: both are homed nowhere.
    const basis = channel("ch-a", 100, ["Comedy"], lib.itemsOf([other]));
    const snap = lib.snapshot();
    const homes = Curation.homes(snap, [basis]);
    const both = lib.itemsOf([anime, live]);

    const grownUp = Curation.lateOn(
      snap,
      channel("ch-l", 200, ["Drama"], both),
      homes,
    );
    expect(titlesOf(grownUp)).toEqual(new Set([live]));
    expect(grownUp.homed).toEqual(new Set([live]));

    const onlyAnime = Curation.lateOn(
      snap,
      channel("ch-y", 301, ["Anime"], both, { theme: animeTheme }),
      homes,
    );
    expect(titlesOf(onlyAnime)).toEqual(new Set([anime]));
    expect(titleWeightOf(onlyAnime.weights, anime)).toBe(2);
  });
});
