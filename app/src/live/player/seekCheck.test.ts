import { checkSeek, SEEK_TOLERANCE_MS } from "./seekCheck";

// Fire's SeekCheck (core/playback SeekCheck.kt): the error is |actual - requested|, and a start or seek landed when it is within
// the tolerance, inclusive, 2 s by default.

describe("checkSeek", () => {
  it("the default tolerance is 2 seconds", () => {
    expect(SEEK_TOLERANCE_MS).toBe(2000);
  });

  it("lands inside the tolerance, either side, and exactly at it", () => {
    expect(checkSeek(40_000, 40_000)).toEqual({ kind: "landed", errorMs: 0 });
    expect(checkSeek(40_000, 41_500)).toEqual({
      kind: "landed",
      errorMs: 1500,
    });
    expect(checkSeek(40_000, 38_500)).toEqual({
      kind: "landed",
      errorMs: 1500,
    });
    expect(checkSeek(40_000, 42_000)).toEqual({
      kind: "landed",
      errorMs: 2000,
    });
    expect(checkSeek(40_000, 38_000)).toEqual({
      kind: "landed",
      errorMs: 2000,
    });
  });

  it("misses outside it, the error always positive", () => {
    expect(checkSeek(40_000, 42_001)).toEqual({
      kind: "missed",
      errorMs: 2001,
    });
    expect(checkSeek(40_000, 36_000)).toEqual({
      kind: "missed",
      errorMs: 4000,
    });
    expect(checkSeek(40_000, 0)).toEqual({ kind: "missed", errorMs: 40_000 });
  });

  it("takes its own tolerance", () => {
    expect(checkSeek(10_000, 10_500, 400).kind).toBe("missed");
    expect(checkSeek(10_000, 10_500, 500).kind).toBe("landed");
  });
});
