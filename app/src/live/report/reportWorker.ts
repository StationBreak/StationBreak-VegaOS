// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { playbackReport } from "@stationbreak/core/src/model/playback";
import type {
  PlaybackReport,
  UserItemState,
} from "@stationbreak/core/src/model/playback";
import type { Session } from "@stationbreak/core/src/model/session";
import type { ReportCalls, ReportServer } from "./reportCalls";
import type { ReportingConfig } from "./reportingConfig";
import { WatchLedger } from "./watchLedger";
import type { AiringKey, OpenAiring, WatchSnapshot } from "./watchLedger";
import type { ReportTarget } from "./playbackReporter";

/** The time source the reporter reads, in epoch milliseconds. */
export interface ReportClock {
  now(): number;
}

/** A running loop that can be stopped: set [cancelled] true to end it at its next wait. */
interface TimerToken {
  cancelled: boolean;
}

/** What the `PlaybackReporter`'s methods queue for its worker. Each carries the time it happened. */
export type ReportEvent =
  | { readonly type: "Sitting"; readonly id: number; readonly at: number }
  | {
      readonly type: "Visit";
      readonly sittingId: number;
      readonly key: AiringKey;
      readonly target: ReportTarget;
      readonly at: number;
      readonly fromMs: number;
    }
  | {
      readonly type: "Stall";
      readonly at: number;
      readonly positionMs: number | null;
    }
  | {
      readonly type: "Resumed";
      readonly at: number;
      readonly fromMs: number | null;
    }
  | {
      readonly type: "Paused";
      readonly at: number;
      readonly positionMs: number | null;
    }
  | { readonly type: "Unpaused"; readonly at: number }
  | {
      readonly type: "Seeking";
      readonly at: number;
      readonly positionMs: number | null;
    }
  | { readonly type: "Seeked"; readonly at: number; readonly toMs: number }
  | { readonly type: "Leave"; readonly at: number }
  /** Watched time from before a screen stop, for the ledger (a kept place, spec 20). */
  | { readonly type: "Seed"; readonly snapshot: WatchSnapshot }
  | { readonly type: "Tick"; readonly visitId: number; readonly at: number }
  | { readonly type: "Close"; readonly at: number };

type VisitEvent = Extract<ReportEvent, { type: "Visit" }>;
type TickEvent = Extract<ReportEvent, { type: "Tick" }>;
type TransportEvent = Extract<
  ReportEvent,
  { type: "Paused" | "Unpaused" | "Seeking" | "Seeked" }
>;

/** Resolves after [ms]; the port of Kotlin's `delay`. */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** True when [a] and [b] are the same airing (the three joined fields, as Kotlin's data-class equality). */
function sameAiring(a: AiringKey, b: AiringKey): boolean {
  return (
    a.channelId.value === b.channelId.value &&
    a.blockStartMs === b.blockStartMs &&
    a.itemId.value === b.itemId.value
  );
}

/**
 * One airing's open visit state, held by the worker: its target, its reporting budget, its pause and silence flags,
 * and the token that stops its tick loop.
 */
class OpenVisit {
  readonly id: number;

  readonly sittingId: number;

  readonly key: AiringKey;

  target: ReportTarget;

  readonly timer: TimerToken | null;

  userDataTries = 0;

  userRead = false;

  resume = 0;

  userPlayed = false;

  /** True once a Playing was ever sent in this visit, so a leave sends Stopped. */
  started = false;

  /** True after a silence ended in a Play: the next check-in is a fresh Playing, not a Progress. */
  needsFreshStart = false;

  /** When the viewer paused, while paused. */
  pausedAt: number | null = null;

  /** True once the pause has outlasted `pauseReportMax` and check-ins have stopped. */
  silent = false;

  constructor(
    id: number,
    sittingId: number,
    key: AiringKey,
    target: ReportTarget,
    timer: TimerToken | null,
  ) {
    this.id = id;
    this.sittingId = sittingId;
    this.key = key;
    this.target = target;
    this.timer = timer;
  }

  report(position: number, paused = false): PlaybackReport {
    return playbackReport(
      this.key.itemId,
      this.target.sourceId,
      this.target.playSessionId,
      BigInt(position),
      paused,
      this.target.playMethod,
      false,
    );
  }

  /** The item's resume position, or 0 once it is played or the app has marked it played (R7). */
  safePosition(marked: boolean): number {
    return this.userPlayed || marked ? 0 : this.resume;
  }
}

/**
 * The I/O half of the reporter: handles one [ReportEvent] at a time (so calls are strictly ordered), keeps the visit
 * state, and talks to the server through [calls]. Touched from one drain loop only. [post] queues a timer's event back
 * onto the same event queue.
 *
 * A visit ends on a leave, on a visit to another airing, on a new sitting and on close; a visit to the airing that is
 * already open (same sitting) just takes the newest target. A Start that timed out may still have reached the server;
 * the next check-in sends Start again, and if the viewer leaves first no Stopped is sent, so the server ends that
 * session itself at the safe position (ADR-0018).
 */
export class ReportWorker {
  private readonly server: ReportServer;

  private readonly session: Session;

  private readonly clock: ReportClock;

  private readonly config: ReportingConfig;

  private readonly calls: ReportCalls;

  private readonly log: (message: string) => void;

  private readonly post: (event: ReportEvent) => void;

  private readonly ledger: WatchLedger;

  /** Ends the open visit's timer loop: the reporter was cut off, so no Tick is worth posting. */
  stopTimers(): void {
    const timer = this.visit?.timer;
    if (timer !== null && timer !== undefined) timer.cancelled = true;
  }

  private visit: OpenVisit | null = null;

  /**
   * The open airing as of the last event handled, published for `PlaybackReporter.snapshot` to read without waiting on
   * this worker; null while none is open.
   */
  published: OpenAiring | null = null;

  private visitCounter = 0;

  constructor(
    server: ReportServer,
    session: Session,
    clock: ReportClock,
    config: ReportingConfig,
    calls: ReportCalls,
    log: (message: string) => void,
    post: (event: ReportEvent) => void,
  ) {
    this.server = server;
    this.session = session;
    this.clock = clock;
    this.config = config;
    this.calls = calls;
    this.log = log;
    this.post = post;
    this.ledger = new WatchLedger(config);
  }

  /** Handles [event], never letting a fault in it end the worker. Returns false once the worker should end. */
  async handle(event: ReportEvent): Promise<boolean> {
    try {
      await this.dispatch(event);
    } catch {
      // One bad event must not silence the run.
      this.log("report error kind=exception");
    } finally {
      // Even after a failed event: never left describing an airing the ledger has moved past.
      this.published = this.ledger.openAiring();
    }
    return event.type !== "Close";
  }

  private async dispatch(event: ReportEvent): Promise<void> {
    switch (event.type) {
      case "Sitting":
        await this.endVisit(event.at);
        this.ledger.sittingStarted(event.id, event.at);
        break;
      case "Visit":
        await this.onVisit(event);
        break;
      case "Stall":
        this.ledger.stall(event.at, event.positionMs);
        break;
      case "Resumed":
        this.ledger.resumed(event.at, event.fromMs);
        break;
      case "Paused":
      case "Unpaused":
      case "Seeking":
      case "Seeked":
        this.onTransport(event);
        break;
      case "Leave":
        await this.endVisit(event.at);
        break;
      case "Seed":
        this.ledger.seed(event.snapshot);
        break;
      case "Tick":
        await this.onTick(event);
        break;
      case "Close":
        await this.endVisit(event.at);
        break;
    }
  }

  private async onVisit(event: VisitEvent): Promise<void> {
    const open = this.visit;
    if (
      open !== null &&
      sameAiring(open.key, event.key) &&
      open.sittingId === event.sittingId
    ) {
      open.target = event.target;
    } else {
      await this.endVisit(event.at);
      this.ledger.enter(event.key, event.at, event.fromMs);
      const dwell = this.ledger.dwell(event.sittingId, event.at);
      const id = ++this.visitCounter;
      const timer = this.calls.halted ? null : this.tickLoop(id, dwell);
      this.visit = new OpenVisit(
        id,
        event.sittingId,
        event.key,
        event.target,
        timer,
      );
    }
  }

  /** The viewer's pause and seek keys, for the open visit (none: nothing to do). */
  private onTransport(event: TransportEvent): void {
    const v = this.visit;
    if (v === null) return;
    switch (event.type) {
      case "Paused":
        this.ledger.pause(event.at, event.positionMs);
        if (v.pausedAt === null) v.pausedAt = event.at;
        break;
      case "Unpaused":
        this.ledger.unpause(event.at);
        // After the silence the server has let the session go: a fresh Playing now, then the cadence.
        if (v.silent) {
          v.needsFreshStart = true;
          this.post({ type: "Tick", visitId: v.id, at: event.at });
        }
        v.pausedAt = null;
        v.silent = false;
        break;
      case "Seeking":
        this.ledger.seeking(event.at, event.positionMs);
        break;
      case "Seeked":
        this.ledger.seeked(event.at, event.toMs);
        break;
    }
  }

  private tickLoop(id: number, dwell: number): TimerToken {
    const token: TimerToken = { cancelled: false };
    void this.runTickLoop(token, id, dwell);
    return token;
  }

  private async runTickLoop(
    token: TimerToken,
    id: number,
    dwell: number,
  ): Promise<void> {
    // Kotlin's delay() returns at once for zero or less: a sitting older than the dwell ticks without waiting.
    if (dwell > 0) await delay(dwell);
    while (!token.cancelled) {
      this.post({ type: "Tick", visitId: id, at: this.clock.now() });
      await delay(this.config.progressEvery);
    }
  }

  private async onTick(event: TickEvent): Promise<void> {
    const open = this.visit;
    const v = open !== null && open.id === event.visitId ? open : null;
    if (v !== null && this.calls.halted) {
      if (v.timer !== null) v.timer.cancelled = true;
    } else if (v !== null) {
      await this.markIfDue(v, event.at);
      if (!this.calls.halted && !this.quiet(v, event.at)) await this.checkIn(v);
    }
  }

  /**
   * True when this tick sends nothing because the viewer is paused: before the first Playing (no Playing while paused),
   * or once the pause has outlasted `pauseReportMax`, which also sets [OpenVisit.silent] and logs it once.
   */
  private quiet(v: OpenVisit, at: number): boolean {
    const since = v.pausedAt;
    const paused = since === null ? 0 : at - since;
    const outlasted =
      v.started && !v.silent && paused >= this.config.pauseReportMax;
    if (outlasted) {
      v.silent = true;
      this.log(`report silent afterMs=${paused}`);
    }
    return since !== null && (!v.started || v.silent || v.needsFreshStart);
  }

  /** One read of the item's user data, within the per-visit budget. True when [v] now knows its resume position. */
  private async readUserData(v: OpenVisit): Promise<boolean> {
    let state: UserItemState | null = null;
    if (v.userDataTries < this.config.userDataAttempts) {
      v.userDataTries++;
      state = await this.calls.call((signal) =>
        this.server.userData(this.session, v.key.itemId, signal),
      );
    }
    if (state !== null) {
      v.resume = Number(state.position);
      v.userPlayed = state.played;
      v.userRead = true;
    }
    return state !== null;
  }

  /** Playing on the first check-in that gets through, Progress after. Always at the safe position. */
  private async checkIn(v: OpenVisit): Promise<void> {
    if (!v.userRead && !(await this.readUserData(v))) return;
    const position = v.safePosition(this.ledger.isMarked(v.key));
    if (v.started && !v.needsFreshStart) {
      const paused = v.pausedAt !== null;
      const sent = await this.calls.call((signal) =>
        this.server.reportProgress(
          this.session,
          v.report(position, paused),
          signal,
        ),
      );
      if (sent !== null) {
        this.log(`report progress ${paused ? "paused=1 " : ""}pos=${position}`);
      }
    } else {
      const sent = await this.calls.call((signal) =>
        this.server.reportStart(this.session, v.report(position), signal),
      );
      if (sent !== null) {
        v.started = true;
        v.needsFreshStart = false;
        this.log(`report start pos=${position}`);
      }
    }
  }

  /** The visit is over as of [at]: stop its timers, mark it played if due, and send Stopped if it was reported playing. */
  private async endVisit(at: number): Promise<void> {
    const v = this.visit;
    if (v !== null) {
      this.visit = null;
      if (v.timer !== null) v.timer.cancelled = true;
      this.ledger.leave(at);
      if (!this.calls.halted) await this.markIfDue(v, at);
      if (!this.calls.halted && v.started) {
        const position = v.safePosition(this.ledger.isMarked(v.key));
        // Failed=true on purpose, though nothing failed (ADR-0018): the position is the safe one, and the server must not
        // store it as a resume point or mark the item played from this stop. The app marks played itself (`markIfDue`).
        const sent = await this.calls.call((signal) =>
          this.server.reportStopped(
            this.session,
            v.report(position),
            true,
            signal,
          ),
        );
        if (sent !== null) this.log(`report stop pos=${position}`);
      }
    }
  }

  private async markIfDue(v: OpenVisit, at: number): Promise<void> {
    if (!v.userPlayed && this.ledger.markDue(v.key, v.target.runtime, at)) {
      const done =
        (await this.calls.call((signal) =>
          this.server.markPlayed(this.session, v.key.itemId, signal),
        )) !== null;
      this.ledger.markResult(v.key, done);
      if (done) this.log("report played");
    }
  }
}
