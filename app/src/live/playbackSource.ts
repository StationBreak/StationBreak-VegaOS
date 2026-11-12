// What the player is told to play for a programme. The one seam between "which item, how far in" (the schedule) and
// "which bytes" (a test stream, or the server). No React or Vega imports.
//
import type { FeederFetch } from "./player/hlsFeeder";

// A target holds a playlist URL, which can name a server: never log one, never put one in an error.

/** Fixed words for why there is nothing to play. Never server text. */
export type NoPlaybackReason =
  /** Test streams exist only in debug builds. */
  | "notAvailableInRelease"
  /** There is no signed-in session to ask the server with. */
  | "noSession"
  /** The server has no stream the device can play for this item. */
  | "noStream";

export type PlaybackTarget =
  | {
      readonly kind: "hlsMse";
      /** Master or media playlist. The feeder fetches it and everything it names, from this origin only. */
      readonly playlistUrl: string;
      /** Sent by the feeder with every request. May hold a credential: never log. */
      readonly headers: Readonly<Record<string, string>>;
      /**
       * How to fetch the playlist and the segments, when the platform's `fetch` is not it. A signed-in server stream sets
       * this: the fetch carries the session's token inside the Jellyfin client and the app never holds it, so `headers`
       * stays empty.
       */
      readonly fetch?: FeederFetch;
      /** The MIME type (with codecs) for the source buffer. */
      readonly sourceBufferType: string;
      /** Where in the media to start the picture. */
      readonly startOffsetMs: number;
      /** No audio track in the stream (the virtual device has no audio sink). */
      readonly videoOnly: boolean;
    }
  | { readonly kind: "none"; readonly reason: NoPlaybackReason };

export interface PlaybackSource {
  /** What to play for `itemId`, starting `offsetMs` into it. */
  describe(itemId: string, offsetMs: number): Promise<PlaybackTarget>;
  /** Called when the screen goes: frees what the source holds elsewhere (a server's transcode). Never throws. */
  release?(): void;
}
