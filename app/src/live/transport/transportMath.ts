// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/** Which way a seek key steps (spec 20): back by `stepBack`, ahead by `stepAhead`. */
export type SeekDirection = "back" | "ahead";

/**
 * A block of airing as the transport sees it: a run of media on a channel. A slate (no item) and a break hold no
 * media, so [positionAt] answers null for them.
 */
export interface AiringBlock {
  readonly startMs: number;
  readonly endMs: number;
  readonly itemId: string | null;
  readonly mediaStartOffsetMs: number;
  readonly isBreak?: boolean;
}

/** The media position of [block] at the virtual time [atMs]: null for a slate or a break, which hold no media. */
export function positionAt(block: AiringBlock, atMs: number): number | null {
  if (block.itemId === null || block.isBreak === true) return null;
  return block.mediaStartOffsetMs + (atMs - block.startMs);
}

/** Where a paused viewer is: the program block being played and the media position. Plain data. */
export interface Place {
  readonly channel: string;
  readonly block: AiringBlock;
  readonly mediaMs: number;
}

/** The live screen's step tunables (spec 20), in milliseconds. */
export interface StepTimings {
  readonly stepBack: number;
  readonly stepAhead: number;
  readonly flipSettle: number;
  readonly flipReleaseFallback: number;
  readonly flipRepeatDelay: number;
  readonly flipRepeatEvery: number;
}

/** The step defaults of the live screen's tunables (spec 14): safe defaults in one place, never inline constants. */
export const DEFAULT_STEP_TIMINGS: StepTimings = {
  stepBack: 10_000,
  stepAhead: 30_000,
  flipSettle: 400,
  flipReleaseFallback: 1_000,
  flipRepeatDelay: 400,
  flipRepeatEvery: 250,
};

/** The block's first media millisecond: where a back seek stops. A slate has no media and counts as 0. */
function inPointMs(block: AiringBlock): number {
  return positionAt(block, block.startMs) ?? 0;
}

/** Where the block is cut: the media position at its end. */
function cutMs(block: AiringBlock): number {
  return positionAt(block, block.endMs) ?? 0;
}

/** The media position at the virtual time [vnowMs]; not capped at the cut. */
function liveMs(block: AiringBlock, vnowMs: number): number {
  return positionAt(block, vnowMs) ?? 0;
}

function behindMs(liveMs: number, mediaMs: number): number {
  return Math.max(0, liveMs - mediaMs);
}

function back(targetMs: number, inPointMs: number): number {
  return Math.max(targetMs, inPointMs);
}

function ahead(targetMs: number, liveMs: number, cutMs: number): number {
  return Math.min(targetMs, Math.min(liveMs, cutMs));
}

/**
 * [fromMs] stepped one press in [direction] on [block]: back by `stepBack`, never before the in-point; ahead by
 * `stepAhead`, never past the lesser of [liveMs] and the cut.
 */
function step(
  fromMs: number,
  direction: SeekDirection,
  timings: StepTimings,
  block: AiringBlock,
  liveMs: number,
): number {
  return direction === "back"
    ? back(fromMs - timings.stepBack, inPointMs(block))
    : ahead(fromMs + timings.stepAhead, liveMs, cutMs(block));
}

/** True when the ahead clamp hit live, which is before the cut: the viewer is back at live. */
function reachesLive(targetMs: number, liveMs: number, cutMs: number): boolean {
  return liveMs < cutMs && targetMs >= liveMs;
}

/** The place arithmetic of pause and seek, all in media milliseconds. */
export const TransportMath = {
  inPointMs,
  cutMs,
  liveMs,
  behindMs,
  back,
  ahead,
  step,
  reachesLive,
};

/**
 * The place to return to at [nowMs] (a fresh sitting: no drift), or null to join live (ADR-0017, 2 as amended). A
 * block not yet started by the clock, or a place at its cut, is dropped; a place ahead of the clock's live position
 * is clamped there (never ahead of the schedule); a block already ended by the clock keeps the place (behind, caught
 * up at the item's end).
 */
export function returnTo(place: Place, nowMs: number): Place | null {
  const block = place.block;
  if (nowMs < block.startMs || place.mediaMs >= TransportMath.cutMs(block))
    return null;
  const live = TransportMath.liveMs(block, nowMs);
  return place.mediaMs > live ? { ...place, mediaMs: live } : place;
}

/** The fields of a [TransportView], as the screen holds them. */
export interface TransportViewFields {
  readonly paused: boolean;
  readonly seeking: boolean;
  readonly seekable: boolean;
  readonly visible: boolean;
  readonly mediaMs: number;
  readonly targetMs: number | null;
  readonly asOfMs: number;
  readonly blockStartMs: number;
  readonly inPointMs: number;
  readonly cutMs: number;
  readonly driftMs: number;
}

/**
 * What the screen shows of the transport while the viewer is behind or paused; null while live. [mediaMs] is the
 * media position as of [asOfMs] (the clock's epoch ms); it moves on from there only while the picture plays.
 * [blockStartMs] is the schedule time of the block's start, [inPointMs] and [cutMs] its media bounds, and [driftMs]
 * how far the sitting runs ahead of the clock.
 */
export class TransportView {
  readonly paused: boolean;

  readonly seeking: boolean;

  readonly seekable: boolean;

  readonly visible: boolean;

  readonly mediaMs: number;

  readonly targetMs: number | null;

  readonly asOfMs: number;

  readonly blockStartMs: number;

  readonly inPointMs: number;

  readonly cutMs: number;

  readonly driftMs: number;

  constructor(fields: TransportViewFields) {
    this.paused = fields.paused;
    this.seeking = fields.seeking;
    this.seekable = fields.seekable;
    this.visible = fields.visible;
    this.mediaMs = fields.mediaMs;
    this.targetMs = fields.targetMs;
    this.asOfMs = fields.asOfMs;
    this.blockStartMs = fields.blockStartMs;
    this.inPointMs = fields.inPointMs;
    this.cutMs = fields.cutMs;
    this.driftMs = fields.driftMs;
  }

  /** The media position that is live at the clock time [nowMs]; not capped at the cut. */
  liveMs(nowMs: number): number {
    return this.inPointMs + (nowMs + this.driftMs - this.blockStartMs);
  }

  /** How far behind live the viewer is at [nowMs], never negative. */
  behindMs(nowMs: number): number {
    const moving = !this.paused && !this.seeking;
    const media = moving ? this.mediaMs + (nowMs - this.asOfMs) : this.mediaMs;
    return TransportMath.behindMs(this.liveMs(nowMs), media);
  }
}

/**
 * The pace of a held step (#430): the press steps at once, then the key's auto-repeats step on a fixed grid from the
 * press, the first [delayMs] after it and then every [everyMs], whatever rate the remote repeats at. At most one step
 * per repeat: a repeat that arrives after a gap (a lost burst) steps once, not once for each step it missed, so the
 * number never jumps further than the viewer could read. Times are the key events' own (uptime milliseconds), so a
 * step of the wall clock cannot stall or rush a hold.
 */
export class HeldFlip {
  private readonly delayMs: number;

  private readonly everyMs: number;

  private pressedAtMs: number | null = null;

  private stepped = 0;

  constructor(delayMs: number, everyMs: number) {
    this.delayMs = delayMs;
    this.everyMs = Math.max(1, everyMs);
  }

  /** A new press (not a repeat) at [atMs]: it steps, and the grid starts from it. */
  press(atMs: number): void {
    this.pressedAtMs = atMs;
    this.stepped = 0;
  }

  /** True when the repeat at [atMs] is due a step. A repeat with no press before it never steps. */
  repeatSteps(atMs: number): boolean {
    const since = this.pressedAtMs === null ? null : atMs - this.pressedAtMs;
    // How many grid points the hold has passed: the first at the delay, then one every step.
    const due =
      since === null || since < this.delayMs
        ? 0
        : 1 + Math.floor((since - this.delayMs) / this.everyMs);
    const steps = due > this.stepped;
    if (steps) this.stepped = due;
    return steps;
  }
}

/** A settled-to place: [toMs] in media time, [live] when an Ahead step's clamp hit the live position. */
export interface StepSettleTarget {
  readonly toMs: number;
  readonly live: boolean;
}

/**
 * When the Back and Ahead steps settle into one seek (spec 20, ADR-0021 2 and 9). It follows the flip's rule (#430,
 * R55): nothing settles while the key is down except [StepTimings.flipReleaseFallback] after the last press or
 * repeat, for a release that never comes; on the release, the target settles at the later of the last press or
 * repeat plus [StepTimings.flipSettle], and now. A tap therefore settles its settle time after its press, so quick
 * taps add up to one seek, and a held key seeks once, when it comes up, even where the remote's first auto-repeat
 * comes after [StepTimings.flipSettle] (480 ms on older hardware).
 *
 * Pure: [nowMs] is the clock (epoch ms). The steps' arithmetic (the clamps) is the caller's; this keeps the target.
 */
export class StepSettle {
  private readonly settleMs: number;

  private readonly fallbackMs: number;

  private readonly pace: HeldFlip;

  private readonly clock: () => number;

  private keyDown = false;

  private lastKeyAtMs = 0;

  private pending: StepSettleTarget | null = null;

  private due: number | null = null;

  constructor(timings: StepTimings, nowMs: () => number) {
    this.settleMs = timings.flipSettle;
    this.fallbackMs = timings.flipReleaseFallback;
    this.pace = new HeldFlip(timings.flipRepeatDelay, timings.flipRepeatEvery);
    this.clock = nowMs;
  }

  /** Where the steps so far add up to; null when none is pending. */
  get target(): StepSettleTarget | null {
    return this.pending;
  }

  /** The clock time (epoch ms) the pending target settles at; null when nothing is waiting to settle. */
  get dueAtMs(): number | null {
    return this.due;
  }

  /**
   * A Back or Ahead press, or a [repeat] of a held one, at the key event's time [atMs] (the clock when null). Each
   * puts the settle off to the release fallback. True when it steps: a press always, a repeat when the pace is due.
   */
  key(repeat: boolean, atMs: number | null): boolean {
    const now = this.clock();
    this.keyDown = true;
    this.lastKeyAtMs = now;
    this.due = now + this.fallbackMs;
    const keyAtMs = atMs ?? now;
    if (!repeat) this.pace.press(keyAtMs);
    return !repeat || this.pace.repeatSteps(keyAtMs);
  }

  /** The steps now add up to [toMs]. */
  aim(toMs: number, live: boolean): void {
    this.pending = { toMs, live };
  }

  /** The key came up: true when the target settles now. A release with no key down does nothing. */
  released(): boolean {
    if (!this.keyDown) return false;
    this.keyDown = false;
    this.due = Math.max(this.lastKeyAtMs + this.settleMs, this.clock());
    return this.isDue();
  }

  isDue(): boolean {
    return this.due !== null && this.clock() >= this.due;
  }

  /** Settles: the pending target, if any, and nothing waits any more. */
  take(): StepSettleTarget | null {
    return this.drop();
  }

  /** Drops the pending target (given back, so it can be logged) and the deadline; the key's state is kept. */
  drop(): StepSettleTarget | null {
    const was = this.pending;
    this.pending = null;
    this.due = null;
    return was;
  }
}
