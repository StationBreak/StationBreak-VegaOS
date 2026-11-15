// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { userItemState } from "@stationbreak/core/src/model/playback";
import type {
  MediaServerError,
  MediaServerErrorKind,
} from "@stationbreak/core/src/ports/mediaServerError";
import { failure, ok } from "@stationbreak/core/src/ports/serverResult";
import { Call, Rig } from "./reporterRig";

beforeEach(() => {
  jest.useFakeTimers({ now: 0 });
});

afterEach(() => {
  jest.useRealTimers();
});

/** A `MediaServerError` of the given kind: the closed set has no builders, so its two fields are set by hand. */
function errorOf(kind: MediaServerErrorKind): MediaServerError {
  return { kind, causes: [] } as unknown as MediaServerError;
}

/** The last item, or the last matching one, as Kotlin `last`/`last { }`. */
function last<T>(items: readonly T[], match?: (item: T) => boolean): T {
  const found = match === undefined ? items : items.filter(match);
  const value = found[found.length - 1];
  if (value === undefined) throw new Error("no matching call");
  return value;
}

/** The only item, or the only matching one, as Kotlin `single`/`single { }`. */
function single<T>(items: readonly T[], match?: (item: T) => boolean): T {
  const found = match === undefined ? items : items.filter(match);
  if (found.length !== 1) {
    throw new Error(`expected exactly one match, found ${found.length}`);
  }
  const value = found[0];
  if (value === undefined) throw new Error("no matching call");
  return value;
}

/** The call at [index], as Kotlin `calls[index]`, for the checks below. */
function callAt(calls: readonly Call[], index: number): Call {
  const call = calls[index];
  if (call === undefined) throw new Error(`no call at ${index}`);
  return call;
}

/** A reported visit (resume point 7 s, Playing at 30 s) with the viewer at 45 s, ready to pause. */
async function playing(rig: Rig): Promise<void> {
  rig.server.set(userItemState(7_000n, false));
  rig.reporter.sittingStarted(1);
  rig.visit(1, "a");
  await rig.at(45_000);
}

describe("PausedReporting", () => {
  it("pausedCheckInsCarryIsPausedAtTheSafePosition", async () => {
    const rig = new Rig();
    await playing(rig);
    rig.reporter.paused();
    await rig.at(60_000);
    expect(last(rig.calls)).toEqual(
      new Call("progress", 60_000, "a", 7_000, false, true),
    );
    expect(single(rig.calls, (call) => call.kind === "start")).toEqual(
      new Call("start", 30_000, "a", 7_000),
    );
  });

  it("pausedCheckInsStopAtPauseReportMax", async () => {
    const rig = new Rig();
    await playing(rig);
    rig.reporter.paused();
    await rig.at(345_000);
    const paused = rig.calls.filter(
      (call) => call.kind === "progress" && call.paused,
    );
    expect(paused.length).toBe(10);
    await rig.at(345_000 + 600_000);
    const progress = rig.calls.filter((call) => call.kind === "progress");
    expect(progress.length).toBe(10);
    const silence = "report silent afterMs=315000";
    expect(rig.lines.filter((line) => line === silence).length).toBe(1);
    expect(
      rig.lines.filter((line) => line.startsWith("report silent")).length,
    ).toBe(1);
  });

  it("playAfterTheSilenceSendsAFreshPlayingAtOnce", async () => {
    const rig = new Rig();
    await playing(rig);
    rig.reporter.paused();
    await rig.at(465_000);
    const before = rig.calls.length;
    rig.reporter.unpaused();
    await rig.at(465_000);
    expect(callAt(rig.calls, before)).toEqual(
      new Call("start", 465_000, "a", 7_000),
    );
    expect(rig.calls.length).toBe(before + 1);
    await rig.at(510_000);
    const after = rig.calls.slice(before + 1);
    expect(after.map((call) => call.atMs)).toEqual([480_000, 510_000]);
    expect(
      after.every(
        (call) =>
          call.kind === "progress" && !call.paused && call.posMs === 7_000,
      ),
    ).toBe(true);
  });

  it("playWithinTheWindowSendsNoSecondPlaying", async () => {
    const rig = new Rig();
    await playing(rig);
    rig.reporter.paused();
    await rig.at(165_000);
    rig.reporter.unpaused();
    await rig.at(195_000);
    expect(rig.calls.filter((call) => call.kind === "start").length).toBe(1);
    expect(last(rig.calls, (call) => call.atMs <= 180_000)).toEqual(
      new Call("progress", 180_000, "a", 7_000),
    );
    expect(last(rig.calls).paused).toBe(false);
  });

  it("aPauseBeforeTheFirstPlayingSendsNothingUntilPlay", async () => {
    const rig = new Rig();
    rig.server.set(userItemState(7_000n, false));
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a");
    await rig.at(10_000);
    rig.reporter.paused();
    await rig.at(600_000);
    expect(rig.calls).toEqual([]);
    rig.reporter.unpaused();
    await rig.at(629_999);
    expect(rig.calls).toEqual([]);
    await rig.at(630_000);
    expect(rig.kinds()).toEqual(["userdata", "start"]);
    expect(last(rig.calls)).toEqual(new Call("start", 630_000, "a", 7_000));
  });

  it("leaveAfterTheSilenceStillSendsAFailedStop", async () => {
    const rig = new Rig();
    await playing(rig);
    rig.reporter.paused();
    await rig.at(465_000);
    rig.reporter.leave();
    await rig.at(470_000);
    expect(last(rig.calls)).toEqual(
      new Call("stopped", 465_000, "a", 7_000, true),
    );
    const later = rig.calls.some(
      (call) => call.kind === "progress" && call.atMs >= 360_000,
    );
    expect(later).toBe(false);
  });

  it("aLeaveAfterAFailedFreshPlayingStillSendsAFailedStop", async () => {
    const rig = new Rig();
    await playing(rig);
    rig.reporter.paused();
    await rig.at(465_000);
    rig.server.startResult = failure(errorOf("Timeout"));
    rig.reporter.unpaused();
    await rig.at(465_000);
    expect(last(rig.calls)).toEqual(new Call("start", 465_000, "a", 7_000));
    rig.reporter.leave();
    await rig.at(470_000);
    expect(last(rig.calls)).toEqual(
      new Call("stopped", 465_000, "a", 7_000, true),
    );
  });

  it("aPauseAfterAFailedFreshPlayingSendsNothingUntilPlay", async () => {
    const rig = new Rig();
    await playing(rig);
    rig.reporter.paused();
    await rig.at(465_000);
    rig.server.startResult = failure(errorOf("Timeout"));
    rig.reporter.unpaused();
    await rig.at(465_000);
    rig.reporter.paused();
    const before = rig.calls.length;
    await rig.at(900_000);
    expect(rig.calls.length).toBe(before);
    rig.server.startResult = ok(undefined);
    rig.reporter.unpaused();
    await rig.at(900_000);
    // The second pause outlasted pauseReportMax too, so the Play sends the fresh Playing at once.
    expect(last(rig.calls)).toEqual(new Call("start", 900_000, "a", 7_000));
  });

  it("aPausedCheckInLogsOnlyLabelsAndNumbers", async () => {
    const rig = new Rig();
    await playing(rig);
    rig.reporter.paused();
    await rig.at(60_000);
    expect(rig.lines.includes("report progress paused=1 pos=7000")).toBe(true);
  });

  it("aSessionErrorStillHaltsWhilePaused", async () => {
    const rig = new Rig();
    await playing(rig);
    rig.reporter.paused();
    rig.server.progressResult = failure(errorOf("SessionExpired"));
    await rig.at(60_000);
    await rig.at(300_000);
    const progress = rig.calls.filter((call) => call.kind === "progress");
    expect(progress.length).toBe(1);
  });

  it("aSeekOrAPauseWithNoVisitIsIgnored", async () => {
    const rig = new Rig();
    rig.reporter.paused();
    rig.reporter.seeking();
    rig.reporter.seeked(1_000);
    rig.reporter.unpaused();
    await rig.at(100_000);
    expect(rig.calls).toEqual([]);
  });

  it("aSnapshotTakenBeforeThePauseIsHandledNeverCountsPastThePlace", async () => {
    // The clock runs ahead of the worker: time passes while the pause still waits in the queue.
    let lagMs = 0;
    const rig = new Rig();
    rig.clock.now = () => Date.now() + lagMs;
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a");
    await rig.at(600_000);
    // Paused at media 10:00; the worker has not handled it when the screen stops 5 minutes later.
    rig.reporter.paused(600_000);
    lagMs = 300_000;

    const place = 600_000;
    const snapshot = rig.reporter.snapshot(place);
    if (snapshot === null) throw new Error("no snapshot");
    const watched = snapshot.spans.reduce(
      (total, span) => total + (span.endMs - span.startMs),
      0,
    );
    expect(watched <= place).toBe(true);
    expect(snapshot.spans.every((span) => span.endMs <= place)).toBe(true);
  });
});
