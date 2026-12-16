// The first tune of the process claims the cold-play wait once (Fire v1.0.0 TuneController `coldPlay.getAndSet(false)`).

describe("claimColdPlay", () => {
  it("is true for the first claim of the process and false for every later one", () => {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { claimColdPlay } =
        require("./liveTimings") as typeof import("./liveTimings");
      expect(claimColdPlay()).toBe(true);
      expect(claimColdPlay()).toBe(false);
      expect(claimColdPlay()).toBe(false);
    });
  });

  it("waits 45 s for the first picture and 20 s for the others", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { COLD_PLAY_TIMEOUT_MS, PLAY_TIMEOUT_MS } =
      require("./liveTimings") as typeof import("./liveTimings");
    expect([COLD_PLAY_TIMEOUT_MS, PLAY_TIMEOUT_MS]).toEqual([45_000, 20_000]);
  });
});
