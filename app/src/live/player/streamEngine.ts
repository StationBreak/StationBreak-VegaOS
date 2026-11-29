// What the player controller needs from a stream engine, and nothing else (issues #124, #127).
//
// The controller is switched over to this in a later step. Keeping the engine behind these types means the
// controller never touches Shaka: no Shaka error, no URL and no header can reach it, only an `EngineFailure`, which
// is numbers and one word.

import type { StreamFetch } from "../streamFetch";

/**
 * A text subtitle to show over the picture, fetched as a separate WebVTT file (#88). `url` is on the playlist's
 * origin and goes through the same fetch; `language` is the track's code, or null when the server gave none.
 */
export interface TextSubtitle {
  readonly url: string;
  readonly language: string | null;
}

/** What one tune needs: the playlist, how to fetch it, and the headers to send (may hold a credential: never log). */
export interface EngineSource {
  readonly playlistUrl: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly fetch: StreamFetch;
  /** The subtitle to show once the stream has loaded, if any. */
  readonly subtitle?: TextSubtitle;
}

/** Why a tune failed, as numbers and a word only: never a message, URL or anything the server said. */
export interface EngineFailure {
  /** "stream": the network, the playlist or a segment. "player": anything else. */
  readonly kind: "stream" | "player";
  /** Shaka's numeric error code, or null when there is none. */
  readonly code: number | null;
  /** For a bad-status network failure: the HTTP status, a whole number from 100 to 599. Absent otherwise. */
  readonly httpStatus?: number;
}

/** Plays one tune on one player. Made by the platform for each tune; destroyed before the player is released. */
export interface StreamEngine {
  /** Attaches to the player and loads the stream, starting `startSeconds` into the media. Never rejects. */
  load(startSeconds: number): Promise<EngineFailure | null>;
  /**
   * Called for each failure the engine reports (fatal-only: every report is the tune's failure, a recoverable Shaka error event
   * included, since an on-demand stream does not go on after one; `createShakaEngine`), from the early report of a first segment's
   * server error to Shaka's own error events. The tune is over once one has been said.
   */
  onError(listener: (failure: EngineFailure) => void): void;
  /** Stops and frees the engine. Never rejects; safe to call more than once. */
  destroy(): Promise<void>;
}
