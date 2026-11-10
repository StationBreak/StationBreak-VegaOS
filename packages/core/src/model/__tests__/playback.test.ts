// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { deviceCapabilities } from "../deviceCapabilities";
import { mediaSourceId } from "../ids";
import {
  mediaSource,
  mediaStreamInfo,
  playbackRequest,
  type MediaStreamInfo,
  type PlaybackRequest,
  type StreamKind,
  type SubtitleDelivery,
} from "../playback";

const capabilities = deviceCapabilities(
  new Set(["mp4", "mkv"]),
  [],
  new Set(["aac"]),
  new Set<string>(),
  6,
);

/** Kotlin's `n.seconds`, in the milliseconds the model measures a duration in. */
function seconds(count: number): bigint {
  return BigInt(count) * 1000n;
}

function request(start: bigint): PlaybackRequest {
  return playbackRequest(capabilities, start, null, null, false);
}

function stream(
  index: number,
  kind: StreamKind,
  delivery: SubtitleDelivery | null = null,
): MediaStreamInfo {
  return mediaStreamInfo(
    index,
    kind,
    "x",
    "eng",
    null,
    null,
    null,
    false,
    false,
    false,
    delivery,
  );
}

describe("PlaybackModelTest", () => {
  test("aNegativeStartIsRejected", () => {
    expect(() => request(seconds(-1))).toThrow();
  });

  test("aZeroStartIsAccepted", () => {
    expect(request(seconds(0)).start).toBe(seconds(0));
  });

  test("theMaximumStreamingBitrateDefaultsToForty", () => {
    expect(capabilities.maxStreamingBitrate).toBe(40_000_000);
  });

  test("streamsKeepTheirServerIndex", () => {
    const source = mediaSource(
      mediaSourceId("s"),
      null,
      "mkv",
      null,
      true,
      true,
      false,
      [stream(3, "AUDIO"), stream(7, "SUBTITLE", "SEPARATE")],
    );
    expect(source.streams.map((each) => each.index)).toEqual([3, 7]);
  });

  test("subtitleDeliveryIsNullForNonSubtitleStreams", () => {
    expect(stream(0, "VIDEO").delivery).toBeNull();
    expect(stream(1, "AUDIO").delivery).toBeNull();
    expect(stream(2, "SUBTITLE", "BURNED_IN").delivery).toBe("BURNED_IN");
  });
});
