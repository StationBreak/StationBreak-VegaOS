// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  fitInputs,
  fitPointsQ16,
  fitScoreQ16,
  specificityQ16,
  type FitInputs,
} from "../fitScore";

// Ported from FitScoreTest.kt.
describe("FitScore", () => {
  // A test builder: every field has a default.
  function inputs(o: Partial<FitInputs> = {}): FitInputs {
    return fitInputs({
      genreHits: 0,
      tagHits: 0,
      themeStudio: false,
      guestOnly: false,
      anchor: false,
      kidOnKid: false,
      formatFits: false,
      toneMs: 0n,
      candidateMs: 0n,
      ...o,
    });
  }

  const plain = (f: FitInputs): bigint => fitScoreQ16(2, f) - specificityQ16(2);

  it("eachTermHasThePrototypesValue", () => {
    expect(plain(inputs())).toBe(0n);
    expect(plain(inputs({ genreHits: 3 }))).toBe(120n << 16n);
    expect(plain(inputs({ tagHits: 1 }))).toBe(35n << 16n);
    expect(plain(inputs({ tagHits: 5 }))).toBe(70n << 16n);
    expect(plain(inputs({ themeStudio: true }))).toBe(120n << 16n);
    expect(plain(inputs({ guestOnly: true }))).toBe(-150n << 16n);
    expect(plain(inputs({ anchor: true }))).toBe(1000n << 16n);
    expect(plain(inputs({ kidOnKid: true }))).toBe(200n << 16n);
    expect(plain(inputs({ formatFits: true }))).toBe(80n << 16n);
    expect(plain(inputs({ toneMs: 5n, candidateMs: 10n }))).toBe(30n << 16n);
  });

  it("theScoreIsTheSpecificityPlusThePoints", () => {
    const f = inputs({
      genreHits: 2,
      tagHits: 1,
      anchor: true,
      guestOnly: true,
      toneMs: 3n,
      candidateMs: 9n,
    });
    const points = fitPointsQ16(2, 1, false, true, true, false, false, 3n, 9n);
    expect(fitScoreQ16(7, f)).toBe(specificityQ16(7) + points);
  });

  it("theToneTermFloors", () => {
    expect(plain(inputs({ toneMs: 1n, candidateMs: 7n }))).toBe(8n << 16n);
  });

  it("noCandidateMsMeansNoToneTerm", () => {
    expect(plain(inputs({ toneMs: 1_000n, candidateMs: 0n }))).toBe(0n);
  });
});
