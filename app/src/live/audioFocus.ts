// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { AudioFocusEvent } from "./player/playerController";

export interface AudioFocusDeps {
  /** A number that changes with every tune, so a pause that belongs to an earlier tune is not mistaken for this one's. */
  tune(): number;
  /** Ends playback and frees what the source holds (the player, the reporting visit, the transcode). */
  stop(): void;
  /** Tunes the channel that was on again, live. */
  retune(): void;
}

/**
 * What the app does with the player's audio focus events (#199; Amazon's media-app rule: on `audiofocuslost` the app
 * stops playback).
 *
 * - `lost`: playback stops. The player does not resume by itself, so nothing is tuned until the viewer asks.
 * - `paused`: the player paused itself and will resume by itself, from where it paused. On a live channel that is behind
 *   the picture it left, so nothing is done while it waits.
 * - `granted` after a `paused` of the same tune: the player is about to resume at the old position, so the channel is
 *   tuned again, live, and the transport is honest again. A `granted` with no pause before it (the player's own first
 *   grant) or after another tune took over is ignored.
 */
export class AudioFocusPolicy {
  private pausedTune: number | null = null;

  constructor(private readonly deps: AudioFocusDeps) {}

  /** True while the current tune's player is paused by the platform, until it is granted or lost. */
  get waiting(): boolean {
    return this.pausedTune !== null && this.pausedTune === this.deps.tune();
  }

  handle(event: AudioFocusEvent): void {
    if (event === "paused") {
      this.pausedTune = this.deps.tune();
    } else if (event === "granted") {
      const resumedTune = this.pausedTune;
      this.pausedTune = null;
      if (resumedTune !== null && resumedTune === this.deps.tune()) {
        this.deps.retune();
      }
    } else {
      this.pausedTune = null;
      this.deps.stop();
    }
  }
}
