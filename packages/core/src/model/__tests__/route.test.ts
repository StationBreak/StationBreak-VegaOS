// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { mediaStreamInfo } from "../playback";
import { routeOf, videoInterlaced, type PlaybackRoute } from "../route";

// The Fire's route decision (core/playback PlaybackResolver.route, ADR-0016) without its direct-play rung: Vega plays only
// through MSE (Shaka over HLS), so a progressive original file is not a route it has. The server's own answer to the device
// profile (`supportsDirectStream`) decides between copying the video into HLS and re-encoding it. The input is only what the
// rule reads, so a test needs no media-source factory.

const open = { burnedIn: false, forceTranscode: false, interlaced: false };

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

  it("an interlaced video is a transcode as a backstop, whatever the server says", () => {
    expect(
      routeOf({ supportsDirectStream: true }, { ...open, interlaced: true }),
    ).toBe("transcode");
  });

  it("an interlaced video changes nothing for a source that is a transcode already", () => {
    expect(
      routeOf({ supportsDirectStream: false }, { ...open, interlaced: true }),
    ).toBe("transcode");
  });

  it("the route type is the two words and no more", () => {
    const routes: PlaybackRoute[] = ["stream", "transcode"];
    expect(routes).toHaveLength(2);
  });
});

describe("videoInterlaced", () => {
  const video = (isInterlaced: boolean | null) =>
    mediaStreamInfo(
      0,
      "VIDEO",
      "h264",
      null,
      null,
      1920,
      1080,
      false,
      true,
      false,
      null,
      0,
      null,
      null,
      null,
      null,
      null,
      false,
      isInterlaced,
    );
  const audio = mediaStreamInfo(
    1,
    "AUDIO",
    "aac",
    null,
    2,
    null,
    null,
    false,
    true,
    false,
    null,
    0,
  );

  it("is true only when the video track is known to be interlaced", () => {
    expect(videoInterlaced({ streams: [video(true), audio] })).toBe(true);
  });

  it("is false for a progressive video, and for one that does not say (unknown is not interlaced)", () => {
    expect(videoInterlaced({ streams: [video(false), audio] })).toBe(false);
    expect(videoInterlaced({ streams: [video(null), audio] })).toBe(false);
  });

  it("is false with no video stream at all", () => {
    expect(videoInterlaced({ streams: [audio] })).toBe(false);
    expect(videoInterlaced({ streams: [] })).toBe(false);
  });

  it("reads the first video track, the one the server plays: a second video track does not decide it", () => {
    expect(
      videoInterlaced({ streams: [video(false), video(true), audio] }),
    ).toBe(false);
    expect(
      videoInterlaced({ streams: [video(true), video(false), audio] }),
    ).toBe(true);
    expect(videoInterlaced({ streams: [audio, video(true)] })).toBe(true);
  });

  it("reads only video streams: the flag on another kind of track is not the picture's", () => {
    const odd = mediaStreamInfo(
      1,
      "AUDIO",
      "aac",
      null,
      2,
      null,
      null,
      false,
      true,
      false,
      null,
      0,
      null,
      null,
      null,
      null,
      null,
      false,
      true,
    );
    expect(videoInterlaced({ streams: [video(false), odd] })).toBe(false);
  });
});
