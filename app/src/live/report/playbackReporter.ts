// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type {
  ItemId,
  MediaSourceId,
  PlaySessionId,
} from "@stationbreak/core";
import type { PlayMethod } from "@stationbreak/core";
import type { Session } from "@stationbreak/core";
import { ReportCalls, type ReportServer } from "./reportCalls";
import {
  ReportWorker,
  type ReportClock,
  type ReportEvent,
} from "./reportWorker";
import {
  DRAIN_CALLS,
  reportingConfig,
  type ReportingConfig,
} from "./reportingConfig";
import type { AiringKey, WatchSnapshot } from "./watchLedger";

/**
 * What the reporter needs to know about the item that is playing: the final media source, play session and delivery
 * method after any fallback, and the [runtime] in milliseconds (null when the server did not say, which means never
 * marked played).
 */
export interface ReportTarget {
  readonly itemId: ItemId;
  readonly sourceId: MediaSourceId;
  readonly playSessionId: PlaySessionId | null;
  readonly playMethod: PlayMethod;
  readonly runtime: number | null;
}

/**
 * Tells the server what the viewer is watching (ADR-0018, spec 16) without ever slowing a tune, hold, cut or flip.
 *
 * Every method only queues an event and returns: none awaits or waits on the network (R1). One drain loop takes the
 * events one at a time, so a Stopped for one airing always goes out before the Playing for the next. The caller must
 * `closeAndJoin` before tearing the reporter down, or the final Stopped is lost with the drain loop; each server call
 * is abandoned after `config.callTimeout`.
 *
 * Policy (the numbers are [config]'s):
 * - A visit is one airing (AiringKey, R3). Watched time lives in a `WatchLedger` for the life of the reporter.
 * - On a fresh sitting the item is reported after `startAfter`; on a sitting older than that, at once (R4). Reporting
 *   starts with a user-data read (at most `userDataAttempts` per visit, one per tick), then Playing at the safe
 *   position: the item's resume position, or 0 when it is played or the app has marked it played (R7). Then a Progress
 *   at that same position every `progressEvery`, and Stopped(failed) at the same position on leave. The real playing
 *   position is never sent.
 * - While paused, check-ins carry `IsPaused` (still at the safe position) for `pauseReportMax`, then nothing is sent;
 *   the next play sends a fresh Playing at once. A leave still sends Stopped (ADR-0021 decision 7).
 * - Once watched time reaches `playedThreshold` of the runtime, the airing is marked played, once, whatever the
 *   user-data read did (R5, R6). A 401 stops all reporting for the run (R9).
 *
 * The caller owns what counts as one visit: a retry of a failed play stays inside the open visit (a visit of the open
 * airing takes the newest target, a stall/resumed pair marks the gap), and `leave` comes only when the block is left
 * for good, which sends Stopped. Stall notes beyond the tune controller's cap of 20 per play over-count watched time.
 *
 * Log lines hold only labels and numbers: `report start|progress|stop|played|silent afterMs=<n>|error kind=<label>`.
 */
export class PlaybackReporter {
  private readonly clock: ReportClock;

  private readonly limitDefault: number;

  private readonly reportWorker: ReportWorker;
  private readonly calls: ReportCalls;

  private readonly queue: ReportEvent[] = [];

  private draining = false;

  private closed = false;
  /** Set by [abort]: nothing more is sent, not even what is queued. */
  private aborted = false;

  private onDrained: (() => void) | null = null;

  constructor(
    server: ReportServer,
    session: Session,
    clock: ReportClock = { now: () => Date.now() },
    config: ReportingConfig = reportingConfig(),
    log: (message: string) => void,
  ) {
    this.clock = clock;
    this.limitDefault = config.callTimeout * DRAIN_CALLS;
    this.calls = new ReportCalls(config, log);
    this.reportWorker = new ReportWorker(
      server,
      session,
      clock,
      config,
      this.calls,
      log,
      (event) => {
        this.enqueue(event);
      },
    );
  }

  /**
   * The open airing's watched time, for a kept place (spec 20): the worker's last published state, its running
   * interval closed at the clock now, and never past [atMostMs] (the kept place's media position) when given, so a
   * pause the worker has not handled yet adds nothing. Never awaits or waits on the worker; null when no airing is open.
   */
  snapshot(atMostMs: number | null = null): WatchSnapshot | null {
    const open = this.reportWorker.published;
    return open === null ? null : open.at(this.clock.now(), atMostMs);
  }

  /** Watched time from before a screen stop, united into its airing's ledger entry; queue it before any [visit]. */
  seed(snapshot: WatchSnapshot): void {
    this.enqueue({ type: "Seed", snapshot });
  }

  /** A new sitting began (a tune or a flip lands). Older than `startAfter`, it reports each item at once. */
  sittingStarted(sittingId: number): void {
    this.enqueue({ type: "Sitting", id: sittingId, at: this.clock.now() });
  }

  /**
   * The viewer is now on [airing] playing [target] from media position [fromMs]. The same airing again in the same
   * sitting continues it.
   */
  visit(
    sittingId: number,
    airing: AiringKey,
    target: ReportTarget,
    fromMs: number,
  ): void {
    this.enqueue({
      type: "Visit",
      sittingId,
      key: airing,
      target,
      at: this.clock.now(),
      fromMs,
    });
  }

  /** The picture stalled at [positionMs] when known; the time until [resumed] (or [leave]) is not watched time. */
  stall(positionMs: number | null = null): void {
    this.enqueue({ type: "Stall", at: this.clock.now(), positionMs });
  }

  /** The picture runs again from where it stopped, or from [fromMs] (a retry at the place). */
  resumed(fromMs: number | null = null): void {
    this.enqueue({ type: "Resumed", at: this.clock.now(), fromMs });
  }

  /** The viewer paused, at [positionMs] when known. Check-ins say so for `pauseReportMax`, then go silent. */
  paused(positionMs: number | null = null): void {
    this.enqueue({ type: "Paused", at: this.clock.now(), positionMs });
  }

  /** The viewer played on after a pause. After the silence, a fresh Playing goes out at once. */
  unpaused(): void {
    this.enqueue({ type: "Unpaused", at: this.clock.now() });
  }

  /** A seek began from [positionMs] when known: the time until [seeked] is not watched time. */
  seeking(positionMs: number | null = null): void {
    this.enqueue({ type: "Seeking", at: this.clock.now(), positionMs });
  }

  /** The seek is done at media position [toMs]: watched time runs on from there. */
  seeked(toMs: number): void {
    this.enqueue({ type: "Seeked", at: this.clock.now(), toMs });
  }

  /**
   * The viewer left the item for good (boundary, flip, exit, or a dead item). Stopped follows, queued behind what is
   * already waiting, if it was reported as playing.
   */
  leave(): void {
    this.enqueue({ type: "Leave", at: this.clock.now() });
  }

  /**
   * A new live screen takes the reporter over: the one before closed it, as after a crash recovery (`LiveRecovery`
   * mounts a fresh screen for the same reporter; Fire's `recoverFrom` keeps its run's). Not after [abort].
   */
  reopen(): void {
    if (!this.aborted) this.closed = false;
  }

  /** The run ended: leaves any open item, sends what is queued, then the reporter ignores everything. */
  close(): void {
    if (this.closed) return;
    this.queue.push({ type: "Close", at: this.clock.now() });
    this.closed = true;
    this.ensureDraining();
  }

  /**
   * Like [close], then waits for the drain loop to send the final Stopped and finish, for at most [limitMs] (a hung
   * call is cut there). Call it before tearing the reporter down.
   */
  async closeAndJoin(limitMs: number = this.limitDefault): Promise<void> {
    this.close();
    await this.awaitDrained(limitMs);
  }

  /**
   * Stops for good: the queue is dropped, the visit's timer ends and no server call starts after this, not even the
   * next call of an event already being handled (the calls are halted). A call already in flight cannot be called back;
   * it was started while its session was current. For a sign-out, after [closeAndJoin], before the session goes.
   */
  abort(): void {
    this.closed = true;
    this.aborted = true;
    this.queue.length = 0;
    this.calls.halted = true;
    this.reportWorker.stopTimers();
  }

  private enqueue(event: ReportEvent): void {
    if (this.closed) return;
    this.queue.push(event);
    this.ensureDraining();
  }

  private ensureDraining(): void {
    if (this.draining) return;
    this.draining = true;
    void this.drain();
  }

  private async drain(): Promise<void> {
    while (this.queue.length > 0 && !this.aborted) {
      const event = this.queue.shift();
      if (event === undefined) break;
      const keepGoing = await this.reportWorker.handle(event);
      // A Close that a `reopen` has overtaken does not end the loop: what was queued since still goes.
      if ((!keepGoing && this.closed) || this.aborted) break;
    }
    this.draining = false;
    const done = this.onDrained;
    this.onDrained = null;
    if (done !== null) done();
  }

  private awaitDrained(limitMs: number): Promise<void> {
    if (!this.draining && this.queue.length === 0) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.onDrained = null;
        resolve();
      }, limitMs);
      this.onDrained = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }
}
