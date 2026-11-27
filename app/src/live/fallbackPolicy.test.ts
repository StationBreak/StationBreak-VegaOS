import { FallbackPolicy, type FallbackTrigger } from "./fallbackPolicy";

const COPY = { token: 7, route: { route: "stream", pin: "src1" } } as const;
const ENCODE = { token: 7, route: { route: "transcode" } } as const;
const MISS: FallbackTrigger = { kind: "landingMiss" };
const failed = (
  failure: Extract<FallbackTrigger, { kind: "error" }>["failure"],
  httpStatus?: number,
): FallbackTrigger => ({ kind: "error", failure, httpStatus });

describe("the tune's one fallback (Fire's TuneController)", () => {
  it("is a forced transcode of the version that failed", () => {
    expect(new FallbackPolicy().decide(COPY, failed("stream"), 7)).toEqual({
      forceTranscode: true,
      sourceId: "src1",
    });
  });

  it.each([
    ["no attempt", null, failed("stream"), 7],
    ["an attempt that already transcoded", ENCODE, failed("stream"), 7],
    ["a timeout", COPY, failed("timeout"), 7],
    ["a 401", COPY, failed("stream", 401), 7],
    ["a 403", COPY, failed("player", 403), 7],
    ["an attempt of an older tune", COPY, failed("stream"), 8],
  ] as const)("none for %s", (_name, attempt, trigger, tune) => {
    expect(new FallbackPolicy().decide(attempt, trigger, tune)).toBeNull();
  });

  describe("a landing miss (the same single fallback)", () => {
    it("is a forced transcode of the version that missed", () => {
      expect(new FallbackPolicy().decide(COPY, MISS, 7)).toEqual({
        forceTranscode: true,
        sourceId: "src1",
      });
    });

    it.each([
      ["no attempt", null, 7],
      ["a transcode, which has nowhere to fall to", ENCODE, 7],
      ["an attempt of an older tune", COPY, 8],
    ] as const)("none for %s", (_name, attempt, tune) => {
      expect(new FallbackPolicy().decide(attempt, MISS, tune)).toBeNull();
    });

    it("shares the tune's one flag with a failure: either one used it, the other gets none", () => {
      const afterFailure = new FallbackPolicy();
      afterFailure.take(7);
      expect(afterFailure.decide(COPY, MISS, 7)).toBeNull();
      const afterMiss = new FallbackPolicy();
      afterMiss.take(7);
      expect(afterMiss.decide(COPY, failed("stream"), 7)).toBeNull();
    });
  });

  it("another status still falls back", () => {
    expect(
      new FallbackPolicy().decide(COPY, failed("stream", 404), 7),
    ).not.toBeNull();
  });

  it("one per tune: once taken, no more for that tune, and the next tune has its own", () => {
    const policy = new FallbackPolicy();
    expect(policy.decide(COPY, failed("stream"), 7)).not.toBeNull();
    // Deciding takes nothing: only `take` does.
    expect(policy.decide(COPY, failed("stream"), 7)).not.toBeNull();
    policy.take(7);
    expect(policy.decide(COPY, failed("stream"), 7)).toBeNull();
    expect(
      policy.decide({ ...COPY, token: 8 }, failed("stream"), 8),
    ).not.toBeNull();
  });
});
