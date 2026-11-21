import type { PlayingTracks, TrackPickerChoice } from "@stationbreak/core";
import type { ReportFacts } from "./report/liveReporting";
// What the player is told to play for a programme. The one seam between "which item, how far in" (the schedule) and
// "which bytes" (a test stream, or the server). No React or Vega imports.
//
import type { StreamFetch } from "./streamFetch";
import type { TextSubtitle } from "./player/streamEngine";

// A target holds a playlist URL, which can name a server: never log one, never put one in an error.

/** Fixed words for why there is nothing to play. Never server text. */
export type NoPlaybackReason =
  /** Test streams exist only in debug builds. */
  | "notAvailableInRelease"
  /** There is no signed-in session to ask the server with. */
  | "noSession"
  /** The server has no stream the device can play for this item, or the describe was overtaken (see `describe`). */
  | "noStream";

export type PlaybackTarget =
  | {
      readonly kind: "hlsMse";
      /** Master or media playlist. The player fetches it and everything it names, from this origin only. */
      readonly playlistUrl: string;
      /** Sent with every request. May hold a credential: never log. */
      readonly headers: Readonly<Record<string, string>>;
      /**
       * How to fetch the playlist and the segments. Required, so no target can fall back to a `fetch` that would send
       * `headers` to wherever a playlist points: a signed-in server stream's fetch carries the session's token inside the
       * Jellyfin client and the app never holds it, so its `headers` stay empty; the debug test stream uses the
       * platform's `fetch` (`platformFetch.ts`).
       */
      readonly fetch: StreamFetch;
      /** Where in the media to start the picture. */
      readonly startOffsetMs: number;
      /** What playback reporting needs of a server stream (ADR-0018); absent for a stream that is not reported. */
      readonly report?: ReportFacts;
      /** A text subtitle to show (#88): the source's default one, when the server sends it as a separate file. */
      readonly subtitle?: TextSubtitle;
    }
  | { readonly kind: "none"; readonly reason: NoPlaybackReason };

/**
 * What a choice from the pickers came to: `applied` (it plays from the next `describe`, and its language or version is
 * kept on the device), `appliedUnsaved` (the same, but the device could not keep it), `unchanged` (it is what already
 * plays: nothing to do), or `stale` (it names a version or a stream that is not what plays now: nothing was done).
 */
export type ChooseResult = "applied" | "appliedUnsaved" | "unchanged" | "stale";

export interface PlaybackSource {
  /**
   * What to play for `itemId`, starting `offsetMs` into it. A later `describe`, or a `release`, overtakes one still in
   * flight: that one may resolve to `none` (and a source that holds something elsewhere frees it), so the caller must drop
   * an answer it has already superseded and never show it. A source whose `describe` has already resolved (the synthetic
   * source's does at once) keeps that answer.
   */
  describe(itemId: string, offsetMs: number): Promise<PlaybackTarget>;
  /**
   * Called when nothing is to play and the source need not hold anything: the app goes to the background, a sign-out is
   * under way and its final report is sent, a block ends into a slate or off air, the screen goes, or the source is
   * replaced by another. That list is the whole contract. It frees what the source holds elsewhere (a server's
   * transcode) and overtakes a `describe` still in flight. It is not final: a later `describe` must work after it (the
   * same screen describes again when the slate ends or the app returns).
   *
   * A replaced source is released without the screen ending its tune, so a `describe` in flight on it resolves to `none`
   * under a tune token that is still current; the live screen would then show its nothing-to-play card. That is not
   * reachable today (the app builds the source from stable inputs; see #173), but a caller that swaps sources must end
   * and restart the tune itself. Never throws.
   */
  release?(): void;
  /**
   * What plays now, for the Audio / Subtitles / Version pickers (`trackPickers`); null when nothing does. Only a source
   * that has versions and tracks to choose from has it.
   */
  playing?(): PlayingTracks | null;
  /**
   * Chooses a row of a picker for the programme on air (#88): the exact track or version applies to the next `describe`
   * of this item, and its language or version is kept on the device for the next programme. Never written to the server.
   * The caller re-describes at the current position to make it play. A choice that is not what plays now is `stale`.
   */
  choose?(choice: TrackPickerChoice): Promise<ChooseResult>;
}
