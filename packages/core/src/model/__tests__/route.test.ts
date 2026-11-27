// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { mediaSourceId } from "../ids";
import { mediaSource } from "../playback";
import { routeOf } from "../route";

// The Fire's route decision (core/playback PlaybackResolver.route, ADR-0016) without its direct-play rung: Vega plays only
// through MSE (Shaka over HLS), so a progressive original file is not a route it has. The server's own answer to the device
// profile (`supportsDirectStream`) decides between copying the video into HLS and re-encoding it.

const source = (directPlay: boolean, directStream: boolean) =>
  mediaSource(
    mediaSourceId("src00001"),
    null,
    "mkv",
    null,
    directPlay,
    directStream,
    true,
  );

describe("routeOf", () => {
  it("is a stream when the server says the video can be copied", () => {
    expect(routeOf(source(false, true), false, false)).toBe("stream");
  });

  it("is a transcode when it cannot", () => {
    expect(routeOf(source(false, false), false, false)).toBe("transcode");
  });

  it("a forced transcode wins over everything the server allows", () => {
    expect(routeOf(source(true, true), false, true)).toBe("transcode");
    expect(routeOf(source(false, true), false, true)).toBe("transcode");
  });

  it("a burned-in subtitle is always a transcode, whatever the server says", () => {
    expect(routeOf(source(true, true), true, false)).toBe("transcode");
  });

  it("whether the server could direct-play does not matter: there is no direct-play route here", () => {
    expect(routeOf(source(true, false), false, false)).toBe("transcode");
    expect(routeOf(source(true, true), false, false)).toBe("stream");
  });
});
