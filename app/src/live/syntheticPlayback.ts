import type { PlaybackSource, PlaybackTarget } from "./playbackSource";
import { platformFetch } from "./platformFetch";

// DEBUG BUILDS ONLY. Plays the player spike's local test stream (vega-player-wt, `spike/player/server.js`, run with
// `MEDIA_DIR=<dir> node server.js`; ffmpeg's `testsrc2` with a burned-in clock). 10.0.2.2 is the Vega Virtual Device's
// address for the development host. The stream is the same clip for every item: it shows that the player, the feeder
// and the retune work, not what the schedule says. It is video-only fMP4 because the virtual device has no audio sink.

/** The spike's loopback test server, as the virtual device reaches it. */
export const TEST_STREAM_ORIGIN = "http://10.0.2.2:18741";
/** Scenario `ok`, video-only fMP4 (`fmp4v`): the one stream the spike measured playing. */
export const TEST_STREAM_PLAYLIST = `${TEST_STREAM_ORIGIN}/ok/fmp4v/master.m3u8`;
/** The clip is 240 s long; offsets past it wrap, so every offset has something to show. */
export const TEST_STREAM_LENGTH_MS = 240_000;
/** The spike's video-only source buffer type. */
export const TEST_STREAM_TYPE = 'video/mp4; codecs="avc1.4d401e"';

export class SyntheticPlaybackSource implements PlaybackSource {
  /** `debugBuild` is `DEBUG_BUILD`: false gives nothing to play, so a release build never reaches 10.0.2.2. */
  constructor(private readonly debugBuild: boolean) {}

  describe(_itemId: string, offsetMs: number): Promise<PlaybackTarget> {
    if (!this.debugBuild) {
      return Promise.resolve({ kind: "none", reason: "notAvailableInRelease" });
    }
    const start = Math.max(0, offsetMs) % TEST_STREAM_LENGTH_MS;
    return Promise.resolve({
      kind: "hlsMse",
      playlistUrl: TEST_STREAM_PLAYLIST,
      headers: {},
      // Loopback test server, debug builds only: the platform's own fetch, and no header at all.
      fetch: platformFetch,
      sourceBufferType: TEST_STREAM_TYPE,
      startOffsetMs: start,
    });
  }
}
