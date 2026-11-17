// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { MediaStreamInfo } from "./playback";

// The Kotlin patterns, case-insensitive and without the `g` flag, so `.test` carries no state. Java's `\s` is ASCII
// whitespace only, where JavaScript's also takes Unicode spaces, so it is spelled out as Java's set.
const COMMENTARY = /commentar/i;
const SDH = /\bsdh\b|hearing[ \t\n\x0B\f\r-]+impaired|deaf/i;
const FORCED = /\bforced\b/i;
const DESCRIPTION =
  /audio[ \t\n\x0B\f\r-]+descri|\bdescriptive\b|\bvisually[ \t\n\x0B\f\r-]+impaired\b/i;

/**
 * What a track is for, beyond its language, as far as the server tells us: {@link commentary} (a director's or cast
 * commentary), {@link sdh} (subtitles for the deaf and hard of hearing, with sound cues), {@link forced} (only the
 * foreign-language lines) and {@link description} (audio description for the blind). The picker labels three of them.
 * Commentary, forced and audio description never carry to the next programme; SDH does, as a preference for such a
 * track within the carried language (design doc B2.6).
 */
export interface TrackFlags {
  /** A director's or cast commentary. */
  readonly commentary: boolean;
  /** Subtitles for the deaf and hard of hearing, with sound cues. */
  readonly sdh: boolean;
  /** Only the foreign-language lines. */
  readonly forced: boolean;
  /** Audio description for the blind. */
  readonly description: boolean;
  /** True when the track is never carried to another programme: commentary, forced or audio description. */
  readonly neverCarries: boolean;
}

/** The flags of a track. Mirrors the Kotlin `TrackFlags` constructor: {@link TrackFlags.neverCarries} is derived. */
export function trackFlags(
  commentary = false,
  sdh = false,
  forced = false,
  description = false,
): TrackFlags {
  return {
    commentary,
    sdh,
    forced,
    description,
    neverCarries: commentary || forced || description,
  };
}

/** The flags of [stream]: the server's own forced and hearing-impaired flags, and what its titles say for the rest. */
export function flagsOf(stream: MediaStreamInfo): TrackFlags {
  return trackFlags(
    matches(stream, COMMENTARY),
    stream.isHearingImpaired || matches(stream, SDH),
    stream.isForced || matches(stream, FORCED),
    matches(stream, DESCRIPTION),
  );
}

/** Whether either of the stream's titles matches [pattern], the Kotlin `containsMatchIn` on title and displayTitle. */
function matches(stream: MediaStreamInfo, pattern: RegExp): boolean {
  return (
    (stream.title !== null && pattern.test(stream.title)) ||
    (stream.displayTitle !== null && pattern.test(stream.displayTitle))
  );
}
