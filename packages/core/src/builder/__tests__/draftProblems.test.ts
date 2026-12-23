// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ChannelDraft, DraftFilters, KeptItem } from "../channelDraft";
import {
  allowsCeiling,
  ceilingFor,
  ratingCeilings,
  ratingTier,
} from "../draftChoices";
import {
  canReshuffle,
  draftProblem,
  draftProblems,
  hasPool,
  keepsReplaceable,
  withTier,
} from "../draftProblems";
import { tierOfNumber, type FamilyTier } from "../familyTier";

// The cases of the reference's `ChannelDraftTest.kt` and `DraftChoicesTest.kt` (Fire v1.0.0).

const NO_FILTERS: DraftFilters = {
  genres: [],
  yearFrom: null,
  yearTo: null,
  minMinutes: null,
  maxMinutes: null,
  only: null,
  maxRating: null,
};

function draft(
  change: Partial<ChannelDraft> = {},
  filters: Partial<DraftFilters> = {},
): ChannelDraft {
  return {
    name: "Mine",
    sources: [{ kind: "genre", key: "Comedy", label: "Comedy" }],
    leaveOut: [],
    filters: { ...NO_FILTERS, ...filters },
    order: "shuffle",
    seriesCap: 3,
    filmCap: 1,
    kept: [],
    tier: null,
    number: 600,
    numberChosen: false,
    seed: 1n,
    adult: false,
    ...change,
  };
}

describe("draftProblem", () => {
  it("lists every problem, what it draws on first", () => {
    const bad = draft(
      { name: " ", sources: [], seriesCap: 11 },
      { yearFrom: 1990, minMinutes: 90, maxMinutes: 30 },
    );
    expect(draftProblems(bad)).toEqual([
      "noSources",
      "yearsIncomplete",
      "minutesReversed",
      "capOutOfRange",
      "nameEmpty",
    ]);
    expect(draftProblem(bad)).toBe("nameEmpty");
    expect(draftProblems(draft())).toEqual([]);
    expect(draftProblem(draft())).toBeNull();
  });

  it("names each problem", () => {
    expect(draftProblem(draft({ name: "a".repeat(101) }))).toBe("nameTooLong");
    expect(draftProblem(draft({ name: "a".repeat(99) + "😀" }))).toBeNull();
    expect(draftProblem(draft({ seriesCap: null }))).toBe("capsIncomplete");
    expect(draftProblem(draft({ order: "inOrder", seriesCap: 11 }))).toBeNull();
    const of = (filters: Partial<DraftFilters>) =>
      draftProblem(draft({}, filters));
    expect(of({ yearFrom: 2000, yearTo: 1990 })).toBe("yearsReversed");
    expect(of({ yearFrom: 0, yearTo: 2000 })).toBe("yearsOutOfRange");
    expect(of({ maxMinutes: 1441 })).toBe("minutesOutOfRange");
    expect(of({ genres: Array(257).fill("G") })).toBe("tooManyGenres");
  });

  it("trims a name as Fire does", () => {
    expect(draftProblem(draft({ name: "\u001C" }))).toBe("nameEmpty");
    expect(draftProblem(draft({ name: "\uFEFF" }))).toBeNull();
  });

  it("limits what is left out, kept studios included", () => {
    const many = Array.from({ length: 256 }, (_, i) => ({
      kind: "tag" as const,
      key: `${i}`,
      label: "",
    }));
    const studio: KeptItem[] = [{ kind: "studioExclusion", name: "A" }];
    expect(draftProblem(draft({ leaveOut: many }))).toBeNull();
    expect(draftProblem(draft({ leaveOut: many, kept: studio }))).toBe(
      "tooManyLeftOut",
    );
  });

  it("leaves a number the builder found, and a ceiling the tier allows", () => {
    expect(draftProblem(draft({ tier: "teens", number: 5 }))).toBeNull();
    for (const rating of ["PG", "PG-13", "TV-14", "G", "TV-Y7-FV"]) {
      const kept = withTier(draft({}, { maxRating: rating }), "teens", 70);
      expect(kept.filters.maxRating).toBe(rating);
    }
  });

  it("counts a kept year range as a source", () => {
    const years: KeptItem[] = [{ kind: "years", from: 1980, to: 1989 }];
    expect(hasPool(draft({ sources: [], kept: years }))).toBe(true);
    const full = Array.from({ length: 256 }, (_, i) => ({
      kind: "tag" as const,
      key: `${i}`,
      label: "",
    }));
    expect(draftProblem(draft({ sources: full, kept: years }))).toBe(
      "tooManySources",
    );
  });

  it("holds a picked number to the tier's band", () => {
    const at = (tier: FamilyTier | null, number: number) =>
      draftProblem(draft({ tier, number, numberChosen: true }));
    expect(at("tots", 33)).toBeNull();
    expect(at("tots", 34)).toBe("kidsNumberOutsideBand");
    expect(at("kids", 66)).toBeNull();
    expect(at("teens", 100)).toBe("tierNumberOutsideBand");
    expect(at(null, 1)).toBe("grownUpNumberInKidsBand");
    expect(at(null, 99)).toBe("grownUpNumberInYoungBand");
    expect(at(null, 100)).toBeNull();
    expect(tierOfNumber(67)).toBe("teens");
  });

  it("says which kept settings the builder can replace", () => {
    const order: KeptItem[] = [{ kind: "order", mode: "chronological" }];
    expect(keepsReplaceable(draft({ order: null, kept: order }))).toBe(true);
    expect(keepsReplaceable(draft({ kept: order }))).toBe(false);
    expect(keepsReplaceable(draft({ kept: [{ kind: "filler" }] }))).toBe(false);
    expect(canReshuffle(draft({ order: null, kept: order }))).toBe(false);
    expect(canReshuffle(draft({ order: "rotation" }))).toBe(false);
    expect(canReshuffle(draft())).toBe(true);
  });
});

describe("family ceilings", () => {
  it("offers each tier its own", () => {
    expect(ratingCeilings(null)).toEqual([
      "TV-Y",
      "TV-Y7",
      "TV-PG",
      "PG-13",
      "TV-14",
      "R",
      "TV-MA",
      "TV-X",
    ]);
    expect(ratingCeilings("tots")).toEqual(["G", "TV-Y7", "PG"]);
    expect(ratingCeilings("teens")).toEqual([
      "TV-Y",
      "TV-Y7",
      "TV-PG",
      "PG-13",
      "TV-14",
    ]);
  });

  it("holds a looser ceiling when a tier is turned on", () => {
    const loose = draft({}, { maxRating: "R" });
    expect(withTier(loose, "tots", 5).filters.maxRating).toBe("PG");
    expect(withTier(loose, "teens", 70).filters.maxRating).toBe("TV-14");
    expect(withTier(draft(), "teens", 70).filters.maxRating).toBe("TV-14");
    const g = draft({}, { maxRating: "G" });
    expect(withTier(g, "kids", 40).filters.maxRating).toBe("G");
    expect(withTier(g, null, 610).filters.maxRating).toBe("G");
  });

  it("places a stored ceiling by its level", () => {
    expect(ratingTier("TV-Y7-FV", null)).toBe(1);
    expect(ratingTier("TV-PG", "tots")).toBe(2);
    expect(ratingTier("TV-14", "teens")).toBe(4);
    expect(ratingTier(null, "teens")).toBeNull();
    expect(allowsCeiling("AU-PG", "teens")).toBe(true);
    expect(ceilingFor("AU-PG", "teens")).toBe("TV-PG");
    expect(ceilingFor("Approved", "teens")).toBe("TV-14");
    expect(allowsCeiling("AU-MA15+", "teens")).toBe(false);
  });
});
