// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { jest } from "@jest/globals";
import type { ChannelId } from "@stationbreak/core/src/model/channelId";
import {
  itemId,
  mediaSourceId,
  playSessionId,
  type ItemId,
} from "@stationbreak/core/src/model/ids";
import {
  userItemState,
  type PlaybackReport,
  type UserItemState,
} from "@stationbreak/core/src/model/playback";
import type { Session } from "@stationbreak/core/src/model/session";
import {
  ok,
  type ServerResult,
} from "@stationbreak/core/src/ports/serverResult";
import { PlaybackReporter, type ReportTarget } from "./playbackReporter";
import type { ReportServer } from "./reportCalls";
import { reportingConfig, type ReportingConfig } from "./reportingConfig";
import type { AiringKey } from "./watchLedger";

/** One server call as the fake server records it (the Kotlin `Call` data class). */
export class Call {
  readonly kind: string;

  readonly atMs: number;

  readonly item: string;

  readonly posMs: number;

  readonly failed: boolean;

  readonly paused: boolean;

  constructor(
    kind: string,
    atMs: number,
    item: string,
    posMs = -1,
    failed = false,
    paused = false,
  ) {
    this.kind = kind;
    this.atMs = atMs;
    this.item = item;
    this.posMs = posMs;
    this.failed = failed;
    this.paused = paused;
  }
}

/**
 * The `ReportServer` the tests drive: it records every call, and can be made to hang, throw or fail, as the Kotlin
 * `RecordingServer` does. It implements only the reporter's five calls, never the whole `MediaServer`; the dummy
 * `FakeMediaServer` behind the Kotlin one is replaced by a plain [userDataResult] holding the same default.
 */
export class RecordingServer implements ReportServer {
  private readonly now: () => number;

  readonly calls: Call[] = [];

  /** The signal each call was given, in the order of [calls] (undefined when the caller gave none). */
  readonly signals: (AbortSignal | undefined)[] = [];

  /** Results handed back by `userData`, oldest first; once empty, [userDataResult] answers. */
  readonly userDataQueue: ServerResult<UserItemState>[] = [];

  stopHangs = false;

  progressHangs = false;

  userDataThrows = false;

  playedHangs = false;

  startResult: ServerResult<void> = ok(undefined);

  progressResult: ServerResult<void> = ok(undefined);

  userDataResult: ServerResult<UserItemState> = ok(userItemState(0n, false));

  constructor(now: () => number) {
    this.now = now;
  }

  async reportStart(
    session: Session,
    report: PlaybackReport,
    signal?: AbortSignal,
  ): Promise<ServerResult<void>> {
    this.signals.push(signal);
    this.calls.push(
      new Call(
        "start",
        this.now(),
        report.itemId.value,
        Number(report.position),
      ),
    );
    return this.startResult;
  }

  async reportProgress(
    session: Session,
    report: PlaybackReport,
    signal?: AbortSignal,
  ): Promise<ServerResult<void>> {
    this.signals.push(signal);
    this.calls.push(
      new Call(
        "progress",
        this.now(),
        report.itemId.value,
        Number(report.position),
        false,
        report.isPaused,
      ),
    );
    if (this.progressHangs) await new Promise<never>(() => {});
    return this.progressResult;
  }

  async reportStopped(
    session: Session,
    report: PlaybackReport,
    failed?: boolean,
    signal?: AbortSignal,
  ): Promise<ServerResult<void>> {
    this.signals.push(signal);
    this.calls.push(
      new Call(
        "stopped",
        this.now(),
        report.itemId.value,
        Number(report.position),
        failed === true,
      ),
    );
    if (this.stopHangs) await new Promise<never>(() => {});
    return ok(undefined);
  }

  async userData(
    session: Session,
    id: ItemId,
    signal?: AbortSignal,
  ): Promise<ServerResult<UserItemState>> {
    this.signals.push(signal);
    this.calls.push(new Call("userdata", this.now(), id.value));
    if (this.userDataThrows) throw new Error("boom");
    return this.userDataQueue.shift() ?? this.userDataResult;
  }

  async markPlayed(
    session: Session,
    id: ItemId,
    signal?: AbortSignal,
  ): Promise<ServerResult<void>> {
    this.signals.push(signal);
    this.calls.push(new Call("played", this.now(), id.value));
    if (this.playedHangs) await new Promise<never>(() => {});
    return ok(undefined);
  }

  set(state: UserItemState): void {
    this.userDataResult = ok(state);
  }
}

/** The airing key for one item in one channel block, as the Kotlin `key` helper builds it. */
export function key(item: string, block = 0, channel = "ch1"): AiringKey {
  const channelId: ChannelId = { idKind: "ChannelId", value: channel };
  return { channelId, blockStartMs: block, itemId: itemId(item) };
}

/** The report target for one item, as the Kotlin `target` helper builds it. */
export function target(
  item: string,
  runtime: number | null = 45 * 60_000,
): ReportTarget {
  return {
    itemId: itemId(item),
    sourceId: mediaSourceId(`src-${item}`),
    playSessionId: playSessionId("ps"),
    playMethod: "DirectPlay",
    runtime,
  };
}

/** The optional bits of a visit, standing in for the Kotlin `Rig.visit` named arguments. */
export interface VisitOptions {
  readonly block?: number;
  readonly runtime?: number | null;
  readonly channel?: string;
  readonly fromMs?: number;
}

/** The one `Session`, built the simplest way the fake server allows; it never reads it. */
export const SESSION = {} as Session;

/** Drives one `PlaybackReporter` on Jest fake timers with a recording server and a live log. */
export class Rig {
  readonly server = new RecordingServer(() => Date.now());

  readonly lines: string[] = [];

  readonly clock = { now: (): number => Date.now() };

  readonly reporter: PlaybackReporter;

  constructor(config: ReportingConfig = reportingConfig()) {
    this.reporter = new PlaybackReporter(
      this.server,
      SESSION,
      this.clock,
      config,
      (message) => {
        this.lines.push(message);
      },
    );
  }

  get calls(): Call[] {
    return this.server.calls;
  }

  /** Advances virtual time to [ms], then flushes the microtask queue, as the Kotlin `at` does. */
  async at(ms: number): Promise<void> {
    const delta = ms - Date.now();
    if (delta > 0) await jest.advanceTimersByTimeAsync(delta);
    await jest.advanceTimersByTimeAsync(0);
  }

  /** The kinds of the recorded calls, in order. */
  kinds(): string[] {
    return this.calls.map((call) => call.kind);
  }

  /** Lands on one airing playing one item, as the Kotlin `Rig.visit` extension does. */
  visit(sitting: number, item: string, options: VisitOptions = {}): void {
    const {
      block = 0,
      runtime = 45 * 60_000,
      channel = "ch1",
      fromMs = 0,
    } = options;
    this.reporter.visit(
      sitting,
      key(item, block, channel),
      target(item, runtime),
      fromMs,
    );
  }
}
