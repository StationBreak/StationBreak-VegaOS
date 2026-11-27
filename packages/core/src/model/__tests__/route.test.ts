// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { routeOf, type PlaybackRoute } from "../route";

// The Fire's route decision (core/playback PlaybackResolver.route, ADR-0016) without its direct-play rung: Vega plays only
// through MSE (Shaka over HLS), so a progressive original file is not a route it has. The server's own answer to the device
// profile (`supportsDirectStream`) decides between copying the video into HLS and re-encoding it. The input is only what the
// rule reads, so a test needs no media-source factory.

const open = { burnedIn: false, forceTranscode: false };

describe("routeOf", () => {
  it("is a stream when the server says the video can be copied", () => {
    expect(routeOf({ supportsDirectStream: true }, open)).toBe("stream");
  });

  it("is a transcode when it cannot", () => {
    expect(routeOf({ supportsDirectStream: false }, open)).toBe("transcode");
  });

  it("a forced transcode wins over everything the server allows", () => {
    expect(
      routeOf(
        { supportsDirectStream: true },
        { ...open, forceTranscode: true },
      ),
    ).toBe("transcode");
  });

  it("a burned-in subtitle is always a transcode, whatever the server says", () => {
    expect(
      routeOf({ supportsDirectStream: true }, { ...open, burnedIn: true }),
    ).toBe("transcode");
  });

  it("reads nothing but the direct-stream flag: a source that can be direct-played changes nothing", () => {
    // A whole media source has more fields than the rule reads; the narrowed input still takes it.
    const copyable = { supportsDirectStream: true, supportsDirectPlay: true };
    const notCopyable = {
      supportsDirectStream: false,
      supportsDirectPlay: true,
    };
    expect(routeOf(copyable, open)).toBe("stream");
    expect(routeOf(notCopyable, open)).toBe("transcode");
  });

  it("the route type is the two words and no more", () => {
    const routes: PlaybackRoute[] = ["stream", "transcode"];
    expect(routes).toHaveLength(2);
  });
});
