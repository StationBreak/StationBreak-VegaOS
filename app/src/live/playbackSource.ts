import type { ReportFacts } from "./report/liveReporting";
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

/** The source buffer's type, and whether it takes an audio track. */
export interface SourceBufferChoice {
  readonly type: string;
  readonly hasAudio: boolean;
}

/** Chooses the source buffer's type from the init segment; throws when the segment cannot be played. */
export type SourceBufferFromInit = (
  initSegment: ArrayBuffer,
) => SourceBufferChoice;

export type PlaybackTarget =
  | {
      readonly kind: "hlsMse";
      /** Master or media playlist. The feeder fetches it and everything it names, from this origin only. */
      readonly playlistUrl: string;
      /** Sent by the feeder with every request. May hold a credential: never log. */
      readonly headers: Readonly<Record<string, string>>;
      /**
       * How to fetch the playlist and the segments. Required, so no target can fall back to a `fetch` that would send
       * `headers` to wherever a playlist points: a signed-in server stream's fetch carries the session's token inside the
       * Jellyfin client and the app never holds it, so its `headers` stay empty; the debug test stream uses the
       * platform's `fetch` (`platformFetch.ts`).
       */
      readonly fetch: FeederFetch;
      /**
       * The MIME type (with codecs) for the source buffer: fixed for a stream whose tracks are known, or chosen from the
       * stream's own init segment, the first thing the feeder appends, for one whose tracks are not (a server stream).
       */
      readonly sourceBufferType: string | SourceBufferFromInit;
      /** Where in the media to start the picture. */
      readonly startOffsetMs: number;
      /** What playback reporting needs of a server stream (ADR-0018); absent for a stream that is not reported. */
      readonly report?: ReportFacts;
    }
  | { readonly kind: "none"; readonly reason: NoPlaybackReason };

export interface PlaybackSource {
  /** What to play for `itemId`, starting `offsetMs` into it. */
  describe(itemId: string, offsetMs: number): Promise<PlaybackTarget>;
  /** Called when the screen goes: frees what the source holds elsewhere (a server's transcode). Never throws. */
  release?(): void;
}
