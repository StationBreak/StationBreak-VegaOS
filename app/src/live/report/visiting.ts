// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { PlaybackReporter } from "./playbackReporter";

/**
 * The reporter's view of one block's play loop (spec 16, R3), ported from the reference's Visiting.kt: the visit spans
 * every try at the block, so a failed play that is retried is one visit, however long the retry takes. It is left only
 * when the block is left for good.
 */
export class Visiting {
  private open = false;

  private failed = false;

  constructor(private readonly reporter: PlaybackReporter | null) {}

  /** True once the picture has played: before that nothing is open, and a pause or seek has nothing to act on. */
  get isOpen(): boolean {
    return this.open;
  }

  /** The visit begins, or (after a failed play) goes on: the time between the failure and now was not watched. */
  playing(fromMs: number, visit: (reporter: PlaybackReporter) => void): void {
    const r = this.reporter;
    if (r === null) return;
    if (this.failed) r.resumed(fromMs);
    this.failed = false;
    visit(r);
    this.open = true;
  }

  /**
   * The play failed: the time until the next play (or the leave) is not watched time. `positionMs` is where the player
   * says it failed (negative when it could not say); a known one closes the interval exactly there.
   */
  failedPlay(positionMs = -1): void {
    if (this.open && !this.failed) {
      this.reporter?.stall(positionMs >= 0 ? positionMs : null);
    }
    if (this.open) this.failed = true;
  }

  /** The viewer paused at `positionMs` when known (forwarded while a visit is open). */
  paused(positionMs: number | null): void {
    if (this.open) this.reporter?.paused(positionMs);
  }

  unpaused(): void {
    if (this.open) this.reporter?.unpaused();
  }

  /** A seek begins from `positionMs`, the player's exact position when known. */
  seeking(positionMs: number | null): void {
    if (this.open) this.reporter?.seeking(positionMs);
  }

  seeked(toMs: number): void {
    if (this.open) this.reporter?.seeked(toMs);
  }

  /** The block is left for good (also safe to call twice). */
  leave(): void {
    if (this.open) this.reporter?.leave();
    this.open = false;
    this.failed = false;
  }
}
