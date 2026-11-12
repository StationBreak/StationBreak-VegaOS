// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { SyntheticLibrary } from "../syntheticLibrary";

// Ported from SyntheticLibraryTest.kt, but for `savedAt`, which is not ported.
describe("SyntheticLibrary", () => {
  it("theSameSizeAndSeedGiveIdenticalItems", () => {
    const first = [...new SyntheticLibrary(500, 7).items()];
    const second = [...new SyntheticLibrary(500, 7).items()];
    expect(first).toEqual(second);
    expect(first.length).toBe(500);
  });

  it("aDifferentSeedGivesDifferentItems", () => {
    const a = [...new SyntheticLibrary(200, 1).items()];
    const b = [...new SyntheticLibrary(200, 2).items()];
    expect(a).not.toEqual(b);
  });

  it("anItemIsTheSameWhetherReadAloneOrInTheSequence", () => {
    const library = new SyntheticLibrary(300, 3);
    expect([...library.items()][123]).toEqual(library.item(123));
  });

  it("aPageIsASliceOfTheWholeAndRunsOutAtTheEnd", () => {
    const library = new SyntheticLibrary(25, 3);
    const all = [...library.items()];
    expect(library.page(10, 10)).toEqual(all.slice(10, 20));
    expect(library.page(20, 10)).toEqual(all.slice(20, 25));
    expect(library.page(25, 10)).toEqual([]);
  });

  it("idsAreUniqueSafeAndAlreadyInAscendingOrder", () => {
    const ids = [...new SyntheticLibrary(2_000, 5).items()].map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([...ids].sort());
    expect(ids.every((id) => /^[0-9a-f]{32}$/.test(id))).toBe(true);
  });

  it("everyItemHasACreationDateAndTheLibraryAsItsParent", () => {
    const library = new SyntheticLibrary(1_000, 9);
    for (const item of library.items()) {
      expect(typeof item.createdAtMs).toBe("bigint");
      expect(item.parentId).toBe(library.libraryId);
    }
  });

  it("onlyVideoKindsAreMadeAndEpisodesCarryTheirSeries", () => {
    const items = [...new SyntheticLibrary(1_000, 11).items()];
    const video = new Set(["Movie", "Episode", "Video", "MusicVideo"]);
    expect(items.every((i) => video.has(i.kind))).toBe(true);
    expect(items.some((i) => i.kind === "Episode")).toBe(true);
    for (const episode of items.filter((i) => i.kind === "Episode")) {
      expect(episode.seriesId).not.toBeNull();
      expect(episode.seasonNumber).not.toBeNull();
      expect(episode.episodeNumber).not.toBeNull();
    }
  });

  it("someItemsHaveNoRuntimeOrAZeroOneAndTheRestHaveAPositiveOne", () => {
    const items = [...new SyntheticLibrary(2_000, 13).items()];
    expect(items.some((i) => i.runtimeMs === null)).toBe(true);
    expect(items.some((i) => i.runtimeMs === 0n)).toBe(true);
    const usable = items.filter(
      (i) => i.runtimeMs !== null && i.runtimeMs !== 0n,
    );
    expect(usable.length).toBeGreaterThan(items.length / 2);
    expect(usable.every((i) => (i.runtimeMs as bigint) > 0n)).toBe(true);
  });

  it("anEmptyLibraryIsFineAndANegativeSizeIsNot", () => {
    expect([...new SyntheticLibrary(0).items()]).toEqual([]);
    expect(() => new SyntheticLibrary(-1)).toThrow(
      new RangeError("size can't be negative"),
    );
    expect(() => new SyntheticLibrary(3).item(3)).toThrow(RangeError);
  });
});
