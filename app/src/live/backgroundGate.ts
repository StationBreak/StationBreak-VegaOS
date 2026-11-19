// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/** What the live screen does when the app leaves and returns; each is the screen's own, so the gate can be tested alone. */
export interface BackgroundGateDeps {
  /** Ends the tune: timers, a pending flip, the air, the reporting visit and the player. */
  dropTune(): void;
  /** Frees what the playback source holds elsewhere (the server transcode). */
  releaseSource(): void;
  /** Tunes again once the app is back: the channel that was on, or the opening one. */
  retune(): void;
}

/**
 * The one place that knows whether the app is in the background (Amazon's media-app rule: playback resources are
 * released when the Lifecycle Manager pushes the app away). Entering drops the tune and releases the source once;
 * leaving tunes again once; nothing may tune in between. Both are safe to repeat.
 */
export class BackgroundGate {
  private away = false;

  constructor(private readonly deps: BackgroundGateDeps) {}

  /** True while the app is in the background: no tune is made then. */
  get inBackground(): boolean {
    return this.away;
  }

  /** The app went to the background (or the screen opened while it already was). */
  enter(): void {
    if (this.away) return;
    this.away = true;
    this.deps.dropTune();
    this.deps.releaseSource();
  }

  /** The app is back. */
  leave(): void {
    if (!this.away) return;
    this.away = false;
    this.deps.retune();
  }

  /**
   * A described stream arrived for a tune that was dropped. Describing it started a transcode on the server that nothing
   * will play, so it is released now when the app is away (no later tune would stop it).
   */
  staleAnswer(): void {
    if (this.away) this.deps.releaseSource();
  }
}
