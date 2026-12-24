// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/** What the live screen does when the app leaves and returns; each is the screen's own, so the gate can be tested alone. */
export interface BackgroundGateDeps {
  /** Ends the tune: timers, a pending flip, the air, the reporting visit and the player. */
  dropTune(): void;
  /** Frees what the playback source holds elsewhere (the server transcode). */
  releaseSource(): void;
  /** Work the return has to wait for before it tunes, or null for none; `isWanted` turns false when the app leaves again. */
  catchUp?(isWanted: () => boolean): Promise<unknown> | null;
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

  // Moved on each time the app leaves, so a return still catching up is given up.
  private departures = 0;

  // The departure whose return is catching up, or null.
  private catchingUp: number | null = null;

  constructor(private readonly deps: BackgroundGateDeps) {}

  /** True while the app is in the background, or its return is still catching up: no tune is made then. */
  get inBackground(): boolean {
    return this.away;
  }

  /** The app went to the background (or the screen opened while it already was). */
  enter(): void {
    this.departures++;
    if (this.away) return;
    this.away = true;
    this.deps.dropTune();
    this.deps.releaseSource();
  }

  /** The app is back. With work to catch up, it stays `inBackground` until that is over, however it ends. */
  leave(): void {
    // A second "back" for the same departure starts no second catch-up.
    if (!this.away || this.catchingUp === this.departures) return;
    const back = () => {
      this.away = false;
      this.deps.retune();
    };
    const departure = this.departures;
    const isWanted = () => departure === this.departures;
    const wait = this.deps.catchUp?.(isWanted) ?? null;
    if (wait === null) {
      back();
      return;
    }
    this.catchingUp = departure;
    const done = () => {
      if (isWanted() && this.away) back();
    };
    wait.then(done, done);
  }
}
