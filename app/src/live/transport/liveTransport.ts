// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { BANNER_MS } from "../liveTimings";
import {
  DEFAULT_STEP_TIMINGS,
  StepSettle,
  TransportMath,
  type AiringBlock,
  type SeekDirection,
  type StepTimings,
} from "./transportMath";

// Pause, back and skip ahead on a live channel (spec 20, ADR-0021), for the live screen: one transport per program block
// played. Pure: the screen passes the clock (`nowMs`) and
// the player's media position (`playerMs`, null when the player cannot say), and carries out the actions it gets back.
// The owner's rules: the schedule never moves; pausing or stepping back puts the viewer behind; catching up happens at
// the item's end, where the next item starts at the schedule's position for it ("catchUp"); Back never goes before the
// block's in-point, Ahead never past live or the cut, and reaching live is "goLive" (a paused picture is sought there); steps add up and seek once.

export type TransportAction =
  | { readonly kind: "pause" }
  | { readonly kind: "resume" }
  | { readonly kind: "seek"; readonly toMs: number }
  | { readonly kind: "goLive"; readonly wasPaused?: true }
  | { readonly kind: "catchUp" };

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

/** An offset in whole seconds (rounded to the nearest) as "1 hour 2 minutes 10 seconds", a unit only when not zero; "" under a second (Fire `OffsetParts`, `SHOWN_AFTER_MS`). */
export function offsetText(offsetMs: number): string {
  if (offsetMs < 1000) return "";
  const total = Math.round(offsetMs / 1000);
  return [
    [Math.floor(total / 3600), "hour"],
    [Math.floor((total % 3600) / 60), "minute"],
    [total % 60, "second"],
  ]
    .filter(([n]) => n !== 0)
    .map(([n, unit]) => plural(n as number, unit as string))
    .join(" ");
}

export class LiveTransport {
  private mode: "live" | "behind" = "live";

  private pausedNow = false;

  private mediaMs = 0;

  private asOfMs = 0;

  private readonly settle: StepSettle;

  private clockMs = 0;

  // The strip while playing behind goes this long after Play or a step (Fire `bannerLinger`, `BehindPlay.show`).
  private shownUntilMs = 0;
  // The tune broke while paused: nothing is tuned until Play, so a step that reaches live stays a paused place.
  private broken = false;
  // A retune for a track switch: no strip until its picture (`show`) or a key.
  private off = false;

  // When the first of the pending steps was pressed: their words hold the offset as of then (Fire `scrubAtMs`).
  private steppedAtMs = 0;

  constructor(
    readonly block: AiringBlock,
    private readonly timings: StepTimings = DEFAULT_STEP_TIMINGS,
  ) {
    this.settle = new StepSettle(timings, () => this.clockMs);
  }

  get behind(): boolean {
    return this.mode === "behind";
  }

  get paused(): boolean {
    return this.pausedNow;
  }

  /** Where the media is at `nowMs`: the player's position when it says, else the last known one moved on while playing. */
  mediaAt(nowMs: number, playerMs: number | null): number {
    if (playerMs !== null) return playerMs;
    if (this.mode === "live") return TransportMath.liveMs(this.block, nowMs);
    if (this.pausedNow) return this.mediaMs;
    return this.mediaMs + (nowMs - this.asOfMs);
  }

  /** How far behind live the viewer is at `nowMs` (0 while live). */
  behindMs(nowMs: number, playerMs: number | null): number {
    if (this.mode === "live") return 0;
    return TransportMath.behindMs(
      TransportMath.liveMs(this.block, nowMs),
      this.mediaAt(nowMs, playerMs),
    );
  }

  /** The schedule's media position at `nowMs` minus the player's: positive when the picture runs behind the schedule, whatever the mode. */
  driftMs(nowMs: number, playerMs: number): number {
    return TransportMath.liveMs(this.block, nowMs) - playerMs;
  }

  /** Play/Pause: pause holds the picture (the viewer is now behind); play carries on from the paused place. */
  toggle(nowMs: number, playerMs: number | null): TransportAction[] {
    this.off = false;
    // Play on a broken picture lands where the steps left it, settled or not.
    if (this.broken) {
      this.fold(nowMs);
      this.broken = false;
    }
    const media = this.mediaAt(nowMs, playerMs);
    this.at(media, nowMs);
    if (this.pausedNow) {
      this.pausedNow = false;
      this.show(nowMs);
      return [{ kind: "resume" }];
    }
    this.mode = "behind";
    this.pausedNow = true;
    return [{ kind: "pause" }];
  }

  /** Play: carries on from the paused place; nothing when the picture is playing (the Fire's `TransportOp.Play`). */
  play(nowMs: number, playerMs: number | null): TransportAction[] {
    return this.pausedNow ? this.toggle(nowMs, playerMs) : [];
  }

  /** Pause: holds the picture; nothing when it is already paused (the Fire's `TransportOp.Pause`). */
  pause(nowMs: number, playerMs: number | null): TransportAction[] {
    return this.pausedNow ? [] : this.toggle(nowMs, playerMs);
  }

  /** The Live button (Fire `TransportOp.GoLive`): back to the schedule's place at once, dropping steps not yet settled. Nothing while live. */
  goLive(): TransportAction[] {
    if (this.mode === "live" && !this.pausedNow) return [];
    this.settle.take();
    this.off = false;
    const wasPaused = this.pausedNow;
    this.mode = "live";
    this.pausedNow = false;
    // Fire takes the strip down at once (`publishTransport(null)`).
    this.hide();
    return [wasPaused ? { kind: "goLive", wasPaused } : { kind: "goLive" }];
  }

  /** A Back or Ahead press (`repeat` for a held key's repeat). Ahead while live and playing does nothing. */
  stepKey(
    direction: SeekDirection,
    nowMs: number,
    playerMs: number | null,
    repeat = false,
  ): TransportAction[] {
    if (direction === "ahead" && this.mode === "live" && !this.pausedNow) {
      return [];
    }
    this.clockMs = nowMs;
    this.off = false;
    if (!this.settle.key(repeat, nowMs)) return [];
    const pending = this.settle.target;
    if (pending === null) this.steppedAtMs = nowMs;
    const fromMs =
      pending !== null ? pending.toMs : this.mediaAt(nowMs, playerMs);
    const liveMs = TransportMath.liveMs(this.block, nowMs);
    const toMs = TransportMath.step(
      fromMs,
      direction,
      this.timings,
      this.block,
      liveMs,
    );
    this.settle.aim(
      toMs,
      direction === "ahead" &&
        TransportMath.reachesLive(
          toMs,
          liveMs,
          TransportMath.cutMs(this.block),
        ),
    );
    return [];
  }

  /** The step key came up: the steps settle into one seek (or, at live, a goLive) when due. */
  stepReleased(nowMs: number): TransportAction[] {
    this.clockMs = nowMs;
    return this.settle.released() ? this.settleNow(nowMs) : [];
  }

  /** A clock tick: a settle that fell due, and the catch-up when a behind play reaches the block's cut. */
  tick(nowMs: number, playerMs: number | null): TransportAction[] {
    this.clockMs = nowMs;
    if (this.settle.isDue()) return this.settleNow(nowMs);
    if (
      this.mode === "behind" &&
      !this.pausedNow &&
      this.mediaAt(nowMs, playerMs) >= TransportMath.cutMs(this.block)
    ) {
      return [{ kind: "catchUp" }];
    }
    return [];
  }

  /** Shows the strip's words again for their linger (Fire `BehindPlay.show`): Play, a step's seek, or a track switch's retune. */
  show(nowMs: number): void {
    this.off = false;
    this.shownUntilMs = nowMs + BANNER_MS;
  }

  /** Takes the strip down until the next picture or key, paused or not (Fire hides it for a track switch's retune). */
  hide(): void {
    this.shownUntilMs = 0;
    this.off = true;
  }

  /** The paused picture's player failed (Fire `heldBroken`): a step still pending is folded into the place. */
  hold(nowMs: number): void {
    this.broken = true;
    this.off = false;
    this.fold(nowMs);
  }

  /** The player of a picture playing behind failed: its place is kept, a step still pending folded in. */
  broke(nowMs: number, playerMs: number | null): void {
    this.at(this.mediaAt(nowMs, playerMs), nowMs);
    this.fold(nowMs);
  }

  /** A kept place's return (Fire `resumeBlock`): behind and paused at `mediaMs` from the start. */
  startPaused(mediaMs: number, nowMs: number): void {
    this.mode = "behind";
    this.pausedNow = true;
    this.at(mediaMs, nowMs);
  }

  /** Whether the strip is up at all (Fire `TransportView.visible`): paused, a step pending, or the linger after `show` not run out. */
  visible(nowMs: number): boolean {
    return (
      !this.off &&
      (this.pausedNow ||
        this.settle.target !== null ||
        nowMs < this.shownUntilMs)
    );
  }

  /**
   * Fire's strip words: "Paused", "Paused, 20 seconds behind", "1 minute 10 seconds behind". Pending steps say where they will land. ""
   * while live, caught up and playing, or playing behind once the strip has lingered.
   */
  line(nowMs: number, playerMs: number | null): string {
    const pending = this.settle.target;
    if (this.off) return "";
    if (pending === null) {
      if (this.mode !== "behind") return "";
      if (!this.visible(nowMs)) return "";
    }
    const behind = offsetText(
      pending === null
        ? this.behindMs(nowMs, playerMs)
        : TransportMath.behindMs(
            TransportMath.liveMs(this.block, this.steppedAtMs),
            pending.toMs,
          ),
    );
    if (behind === "") return this.pausedNow ? "Paused" : "";
    return this.pausedNow ? `Paused, ${behind} behind` : `${behind} behind`;
  }

  private settleNow(nowMs: number): TransportAction[] {
    const target = this.settle.take();
    if (target === null) return [];
    // A paused picture stepped to live stays paused there (Fire `settle`: `!paused && toLive && goLive()`).
    if (target.live && !this.pausedNow) {
      this.mode = "live";
      this.hide();
      return [{ kind: "goLive" }];
    }
    this.mode = "behind";
    this.show(nowMs);
    this.at(target.toMs, nowMs);
    return [{ kind: "seek", toMs: target.toMs }];
  }

  /** Whether `mediaMs` is at or past the block's cut: nothing of the item is left to play there. */
  atCut(mediaMs: number): boolean {
    return mediaMs >= TransportMath.cutMs(this.block);
  }

  private fold(nowMs: number): void {
    const target = this.settle.take();
    if (target === null) return;
    this.mode = "behind";
    this.at(target.toMs, nowMs);
  }

  private at(mediaMs: number, nowMs: number): void {
    this.mediaMs = mediaMs;
    this.asOfMs = nowMs;
  }
}
