// What the player is told to play for a programme. The one seam between "which item, how far in" (the schedule) and
// "which bytes" (a test stream, or the server). No React or Vega imports.
//
// A target holds a playlist URL, which can name a server: never log one, never put one in an error.

/** Fixed words for why there is nothing to play. Never server text. */
export type NoPlaybackReason =
  /** Test streams exist only in debug builds. */
  | "notAvailableInRelease"
  /** The server stream request is not built yet (see `ServerPlaybackSource`). */
  | "serverStreamNotImplemented"
  /** The server has no stream the device can play for this item. */
  | "noStream";

export type PlaybackTarget =
  | {
      readonly kind: "hlsMse";
      /** Master or media playlist. The feeder fetches it and everything it names, from this origin only. */
      readonly playlistUrl: string;
      /** Sent by the feeder with every request. May hold a credential: never log. */
      readonly headers: Readonly<Record<string, string>>;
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
}
