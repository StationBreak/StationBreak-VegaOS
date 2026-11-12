import { ServerPlaybackSource } from "./serverPlayback";
import {
  SyntheticPlaybackSource,
  TEST_STREAM_LENGTH_MS,
  TEST_STREAM_ORIGIN,
} from "./syntheticPlayback";

describe("SyntheticPlaybackSource", () => {
  it("points at the loopback test stream, video only, starting at the offset", async () => {
    const target = await new SyntheticPlaybackSource(true).describe(
      "item",
      61_000,
    );
    expect(target).toMatchObject({
      kind: "hlsMse",
      videoOnly: true,
      startOffsetMs: 61_000,
      headers: {},
    });
    if (target.kind !== "hlsMse") throw new Error("setup");
    expect(target.playlistUrl.startsWith(`${TEST_STREAM_ORIGIN}/`)).toBe(true);
    expect(new URL(target.playlistUrl).hostname).toBe("10.0.2.2");
    expect(target.playlistUrl.endsWith("/master.m3u8")).toBe(true);
  });

  it("wraps an offset past the clip, and never goes negative", async () => {
    const source = new SyntheticPlaybackSource(true);
    const wrapped = await source.describe(
      "i",
      TEST_STREAM_LENGTH_MS * 3 + 5000,
    );
    expect(wrapped).toMatchObject({ startOffsetMs: 5000 });
    expect(await source.describe("i", -10)).toMatchObject({ startOffsetMs: 0 });
  });

  it("gives nothing in a release build", async () => {
    expect(await new SyntheticPlaybackSource(false).describe("i", 0)).toEqual({
      kind: "none",
      reason: "notAvailableInRelease",
    });
  });
});

describe("ServerPlaybackSource", () => {
  it("says the server stream is not built yet", async () => {
    expect(await new ServerPlaybackSource().describe()).toEqual({
      kind: "none",
      reason: "serverStreamNotImplemented",
    });
  });
});
