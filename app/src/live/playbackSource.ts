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
  | "noStream"
  /** The server refused the session (401 or 403): signing out is under way, or being checked. */
  | "refused";

/**
 * How the stream reaches the screen: a re-encode ("transcode"), or a copy of the video ("stream"). A copy carries `pin`, the
 * version (media source id) it plays, so the fallback to a transcode can ask for that same version: a copy without its
 * pin cannot be written.
 */
export type TargetRoute =
  | { readonly route: "transcode" }
  | { readonly route: "stream"; readonly pin: string };

export type PlaybackTarget =
  | ({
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
      /**
       * A number for the sign-in the stream was described under (not secret, and not the session): handed back to
       * `rememberFailedCopy`, which ignores it once that sign-in has ended. Absent for a source with no sign-in.
       */
      readonly sessionKey?: number;
    } & TargetRoute)
  | { readonly kind: "none"; readonly reason: NoPlaybackReason };

/**
 * What a choice from the pickers came to: `applied` (it plays from the next `describe`), `unchanged` (it is what already plays: nothing to do), `stale` (the row was built from an old
 * render: it names a version or a stream that is not what plays now, so the pickers should be rebuilt from `playing()`),
 * or `busy` (nothing is chosen on right now: a stream is being described, or there is none: not a stale row, so nothing
 * to rebuild, and the choice can be made again when something plays).
 */
export type ChooseVerdict = "applied" | "unchanged" | "stale" | "busy";

/**
 * A choice's verdict, at once, and what the caller does once it knows whether the choice played (Fire `Switching.kt`: a choice is
 * kept for the next programmes only after the switch took, and a switch that did not play is undone).
 */
export interface Chosen {
  readonly verdict: ChooseVerdict;
  /**
   * The choice played: keeps what it carries (its language or version) on the device for the next programme. True when the device kept
   * it (or there was nothing to keep, or no store), false when it could not (the choice still holds for this programme). Never rejects,
   * settles within a few seconds, and asks the device once however often it is called. For any verdict but `applied`: true, at once.
   */
  keep(): Promise<boolean>;
  /**
   * The choice did not play: the programme's choice goes back to what it was before this one, so the next `describe` of the item plays
   * that, and nothing is kept. Does nothing for any verdict but `applied`, or once a later choice has replaced this one.
   */
  revert(): void;
}

/** What a source offers the pickers: what plays now, and choosing a row. Both or neither (a source has `tracks` or not). */
export interface TrackChoosing {
  /** What plays now, for the Audio / Subtitles / Version pickers (`trackPickers`); null when nothing does. */
  playing(): PlayingTracks | null;
  /**
   * Chooses a row of a picker for the programme on air (#88): the exact track or version applies to the next `describe` of
   * this item. Never written to the server. The caller re-describes at the current position to make it play, then `keep`s it (its
   * language or version stays on the device for the next programme) when it did, or `revert`s it when it did not.
   */
  choose(choice: TrackPickerChoice): Chosen;
}

/** What a describe may be asked beyond the item and the offset: the fallback of a tune whose first attempt failed. */
export interface DescribeOptions {
  /** Re-encode the video whatever the server would allow (the fallback: no second one is made). */
  readonly forceTranscode?: boolean;
  /**
   * Prefer this version (a media source id): the one that just failed. A preference, not a guarantee: when the item no
   * longer offers it, the usual choice plays and that is not an error.
   */
  readonly sourceId?: string;
}

export interface PlaybackSource {
  /**
   * What to play for `itemId`, starting `offsetMs` into it. A later `describe`, or a `release`, overtakes one still in
   * flight: that one may resolve to `none` (and a source that holds something elsewhere frees it), so the caller must drop
   * an answer it has already superseded and never show it. A source whose `describe` has already resolved (the synthetic
   * source's does at once) keeps that answer. The overtaking is synchronous: the previous stream's transcode is told to stop
   * before the new one's playback request is made, so a fallback never starts its encode beside the one it replaces.
   */
  describe(
    itemId: string,
    offsetMs: number,
    options?: DescribeOptions,
  ): Promise<PlaybackTarget>;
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
  release?(keepNextUp?: boolean): void;
  /**
   * The copy of `itemId` failed on the player (a player or decode error) or with a plain 500 (a missing file) and the fallback ran: the
   * source may send its next tunes and seeks straight to a transcode. A hint only, never persisted; absent for a source that has no copy to fail.
   */
  rememberFailedCopy?(itemId: string, sessionKey: number | undefined): void;
  /**
   * Describes `itemId` ahead of a flip to it, for `lifetimeMs` (a look-ahead: no player, no stream); the next `describe` of that item
   * uses it. With `warmBytes` (the one neighbour in the direction of the last flip) a copy's first bytes are kept too. Silent: it never
   * fails or signs out. A hint, absent for a source with nothing to ask ahead. With `nextUp` it is the programme after this
   * one on the channel on: a copy's first bytes are always kept, it is held until just past its start, apart from the neighbours,
   * and `release(true)` leaves it (a station break, a file that ends early).
   */
  prepare?(
    itemId: string,
    lifetimeMs: number,
    warmBytes?: boolean,
    nextUp?: boolean,
  ): void;
  /** Lets go of the `nextUp` answer, asked or held: the viewer went behind, so it is not what follows. */
  dropNextUp?(): void;
  /** Forgets everything `rememberFailedCopy` kept: called when the user signs out. */
  forgetFailedCopies?(): void;
  /** The pickers' side of the source (#88); absent for a source with no versions or tracks to choose from. */
  readonly tracks?: TrackChoosing;
}
