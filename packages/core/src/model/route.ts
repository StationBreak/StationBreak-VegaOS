// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { MediaSource } from "./playback";

// Which way an item reaches the screen. The Fire app has three routes, in order (core/playback PlaybackResolver.route, ADR-0016
// 8): DIRECT_PLAY (the original file played progressively), DIRECT_STREAM (an HLS stream whose video the server copies) and
// TRANSCODE (HLS with the video re-encoded). Vega plays only through MSE (Shaka over HLS), so it has no progressive route: its
// ladder is "stream" then "transcode". Fire's audio rule (`audioPlays`) gates only DIRECT_PLAY, so it has no place here. No
// React or Vega imports.

/** How an item reaches the screen on Vega: HLS with the video copied, or HLS with it re-encoded. */
export type PlaybackRoute = "stream" | "transcode";

/** What the rule reads besides the source. */
export interface RouteInput {
  /** The chosen subtitle is drawn into the picture by the server, which only a transcode can do. */
  readonly burnedIn: boolean;
  /** Re-encode whatever the server allows: the app-wide switch, and the fallback of a tune whose copy failed. */
  readonly forceTranscode: boolean;
  /**
   * The video is known to be interlaced (`videoInterlaced`): a backstop for a server that offers the copy of one anyway, which the
   * stick decodes badly. Goes past the Fire, which has no such check.
   */
  readonly interlaced: boolean;
}

/**
 * Whether the video the server plays for `source` is known to be interlaced: its first video track (the server's own choice, as the
 * stream request names no video index; an attached picture is not a video track here), and `IsInterlaced` true on it. A second video
 * track does not decide it; unknown is not interlaced.
 */
export function videoInterlaced(source: Pick<MediaSource, "streams">): boolean {
  return source.streams.find((s) => s.kind === "VIDEO")?.isInterlaced === true;
}

/**
 * The route for `source`: a forced transcode, or a subtitle burned into the picture, is a transcode; else a stream when the
 * server's answer to the device profile we sent says the video can be copied (`supportsDirectStream`); else a transcode.
 * It reads only that one flag (a source that could be direct-played changes nothing: there is no such route here).
 *
 * The contract for the fallback of a tune whose copy failed: it is expressed purely by the caller asking again with
 * `forceTranscode: true` (the same source, the same start). There is no reason or second result to carry.
 */
export function routeOf(
  source: Pick<MediaSource, "supportsDirectStream">,
  { burnedIn, forceTranscode, interlaced }: RouteInput,
): PlaybackRoute {
  if (forceTranscode || burnedIn || interlaced) return "transcode";
  return source.supportsDirectStream ? "stream" : "transcode";
}
