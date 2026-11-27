// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { MediaSource } from "./playback";

// Which way an item reaches the screen. The Fire app has three routes, in order (core/playback PlaybackResolver.route, ADR-0016
// 8): DIRECT_PLAY (the original file played progressively), DIRECT_STREAM (an HLS stream whose video the server copies) and
// TRANSCODE (HLS with the video re-encoded). Vega plays only through MSE (Shaka over HLS), so it has no progressive route: its
// ladder is "stream" then "transcode". Fire's audio rule (`audioPlays`) gates only DIRECT_PLAY, so it has no place here. No
// React or Vega imports.

export type Route = "stream" | "transcode";

/**
 * The route for `source`: a forced transcode, or a subtitle burned into the picture, is a transcode; else a stream when the
 * server's answer to the device profile we sent says the video can be copied (`supportsDirectStream`); else a transcode.
 */
export function routeOf(
  source: MediaSource,
  burnedIn: boolean,
  forced: boolean,
): Route {
  if (forced || burnedIn) return "transcode";
  return source.supportsDirectStream ? "stream" : "transcode";
}
