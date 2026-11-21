// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { userItemState } from "@stationbreak/core/src/model/playback";
import type {
  MediaServerError,
  MediaServerErrorKind,
} from "@stationbreak/core/src/ports/mediaServerError";
import { failure } from "@stationbreak/core/src/ports/serverResult";
import { reportingConfig } from "./reportingConfig";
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

describe("PlaybackReporter", () => {
  it("a fresh tune sends nothing before 30 s then userdata and Playing at the safe position and check-ins", async () => {
    const rig = new Rig();
    rig.server.set(userItemState(7_000n, false));
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a");
    await rig.at(29_999);
    expect(rig.calls).toEqual([]);
    await rig.at(30_000);
    expect(rig.kinds()).toEqual(["userdata", "start"]);
    expect(last(rig.calls)).toEqual(new Call("start", 30_000, "a", 7_000));
    await rig.at(60_000);
    await rig.at(90_000);
    expect(rig.calls.filter((call) => call.kind === "progress")).toEqual([
      new Call("progress", 60_000, "a", 7_000),
      new Call("progress", 90_000, "a", 7_000),
    ]);
    await rig.at(91_000);
    rig.reporter.leave();
    await rig.at(93_000);
    expect(last(rig.calls)).toEqual(
      new Call("stopped", 91_000, "a", 7_000, true),
    );
  });

  // #192: Failed=true on a normal leave is deliberate, not an error report. The reference app does it (ADR-0018, report
  // a safe position; ReportWorker.kt `reportStopped(..., failed = true)`), because Jellyfin's OnPlaybackStopped returns
  // before touching user data when Failed is set (Emby.Server.Implementations/Session/SessionManager.cs, as the ADR
  // records): the live sitting reports a safe position, and the app marks the item played itself, so the server must not
  // store the resume point or mark played from the stop. The other calls never carry it.
  it("every normal leave sends Stopped with Failed=true at the safe position, and no other call is marked failed", async () => {
    const rig = new Rig();
    rig.server.set(userItemState(7_000n, false));
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a");
    await rig.at(30_000);
    await rig.at(60_000);
    rig.reporter.leave();
    await rig.at(61_000);
    const stopped = rig.calls.filter((call) => call.kind === "stopped");
    expect(stopped).toEqual([new Call("stopped", 60_000, "a", 7_000, true)]);
    expect(
      rig.calls.filter((call) => call.kind !== "stopped").map((c) => c.failed),
    ).not.toContain(true);
  });

  it("an unwatched item reports position 0", async () => {
    const rig = new Rig();
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a");
    await rig.at(30_000);
    expect(single(rig.calls, (call) => call.kind === "start").posMs).toBe(0);
  });

  it("a played item reports position 0 even with a resume point", async () => {
    const rig = new Rig();
    rig.server.set(userItemState(9_000n, true));
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a");
    await rig.at(30_000);
    expect(single(rig.calls, (call) => call.kind === "start").posMs).toBe(0);
  });

  it("a settled sitting reports the next airing at once", async () => {
    const rig = new Rig();
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a");
    await rig.at(31_000);
    rig.reporter.leave();
    rig.visit(1, "b", { block: 1 });
    await rig.at(31_000);
    expect(rig.kinds()).toEqual([
      "userdata",
      "start",
      "stopped",
      "userdata",
      "start",
    ]);
    expect(last(rig.calls)).toEqual(new Call("start", 31_000, "b", 0));
  });

  it("a retry of the same airing in the same sitting is one visit and one Playing", async () => {
    const rig = new Rig();
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a");
    await rig.at(10_000);
    rig.visit(1, "a");
    await rig.at(40_000);
    rig.visit(1, "a");
    await rig.at(70_000);
    expect(rig.kinds().filter((kind) => kind === "start").length).toBe(1);
    expect(rig.kinds().filter((kind) => kind === "userdata").length).toBe(1);
    expect(rig.kinds().filter((kind) => kind === "progress").length).toBe(1);
  });

  it("flipping away inside 30 s reports nothing and flipping back adds the watched time up", async () => {
    const rig = new Rig(reportingConfig({ startAfter: 30_000 }));
    const short = 100_000;
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a", { runtime: short });
    await rig.at(25_000);
    rig.reporter.leave();
    await rig.at(60_000);
    expect(rig.calls).toEqual([]);

    rig.reporter.sittingStarted(2);
    // live: the channel has moved on while the viewer was away, so this stretch of media is new
    rig.visit(2, "a", { runtime: short, fromMs: 60_000 });
    await rig.at(60_000 + 64_999);
    // 25 s + 65 s = 90 s needs the full runtime x 0.9; one millisecond short of it, nothing is marked
    expect(rig.calls.every((call) => call.kind !== "played")).toBe(true);
    await rig.at(60_000 + 65_000);
    // ticks run at 30 s and 60 s of the second visit; the mark is judged at the next tick or the leave
    rig.reporter.leave();
    await rig.at(60_000 + 67_000);
    expect(rig.calls.filter((call) => call.kind === "played").length).toBe(1);
  });

  it("a stall is not watched time and an open stall at leave is subtracted", async () => {
    const rig = new Rig();
    const runtime = 100_000;
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a", { runtime });
    await rig.at(20_000);
    rig.reporter.stall();
    await rig.at(60_000); // 40 s stalled
    rig.reporter.resumed();
    await rig.at(130_000); // watched 20 + 70 = 90 s - exactly at the threshold
    rig.reporter.leave();
    await rig.at(132_000);
    expect(rig.calls.filter((call) => call.kind === "played").length).toBe(1);
  });

  it("an open stall at leave subtracts", async () => {
    const rig = new Rig();
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a", { runtime: 100_000 });
    await rig.at(50_000);
    rig.reporter.stall();
    await rig.at(200_000);
    rig.reporter.leave();
    await rig.at(202_000);
    expect(rig.calls.every((call) => call.kind !== "played")).toBe(true);
  });

  it("every server call is given an abort signal, so a call the reporter gives up on can be cut (#143)", async () => {
    const rig = new Rig();
    rig.server.set(userItemState(11_000n, false));
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a", { runtime: 100_000 });
    await rig.at(30_000);
    await rig.at(60_000);
    await rig.at(90_000);
    rig.reporter.leave();
    await rig.at(123_000);
    // All five kinds were made, and none without a signal.
    expect([...new Set(rig.kinds())].sort()).toEqual([
      "played",
      "progress",
      "start",
      "stopped",
      "userdata",
    ]);
    expect(rig.server.signals).toHaveLength(rig.calls.length);
    expect(rig.server.signals.every((s) => s instanceof AbortSignal)).toBe(
      true,
    );
  });

  it("at 90 percent watched the item is marked played once and later reports use position 0", async () => {
    const rig = new Rig();
    rig.server.set(userItemState(11_000n, false));
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a", { runtime: 100_000 });
    await rig.at(30_000);
    await rig.at(60_000);
    await rig.at(90_000); // the 90 s tick: exactly 0.9 x 100 s
    await rig.at(120_000);
    await rig.at(121_000);
    rig.reporter.leave();
    await rig.at(123_000);
    expect(rig.calls.filter((call) => call.kind === "played").length).toBe(1);
    const reported = rig.calls.filter(
      (call) => call.kind === "start" || call.kind === "progress",
    );
    expect(reported.map((call) => call.posMs).slice(0, 3)).toEqual([
      11_000, 11_000, 0,
    ]);
    expect(last(rig.calls, (call) => call.kind === "progress").posMs).toBe(0);
    expect(last(rig.calls)).toEqual(new Call("stopped", 121_000, "a", 0, true));
  });

  it("marking is gated on watched time not on a user data read", async () => {
    const rig = new Rig();
    for (let i = 0; i < 3; i++) {
      rig.server.userDataQueue.push(failure(errorOf("Unknown")));
    }
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a", { runtime: 60_000 });
    await rig.at(60_000);
    rig.reporter.leave();
    await rig.at(62_000);
    expect(rig.calls.filter((call) => call.kind === "played").length).toBe(1);
    expect(rig.calls.every((call) => call.kind !== "start")).toBe(true);
  });

  it("an unknown runtime never marks played", async () => {
    const rig = new Rig();
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a", { runtime: null });
    await rig.at(10 * 60_000);
    rig.reporter.leave();
    await rig.at(10 * 60_000 + 2_000);
    expect(rig.calls.every((call) => call.kind !== "played")).toBe(true);
  });

  it("user data failing twice then succeeding starts reporting on the third tick", async () => {
    const rig = new Rig();
    for (let i = 0; i < 2; i++) {
      rig.server.userDataQueue.push(failure(errorOf("Timeout")));
    }
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a");
    await rig.at(30_000);
    await rig.at(60_000);
    expect(rig.calls.every((call) => call.kind !== "start")).toBe(true);
    await rig.at(90_000);
    expect(single(rig.calls, (call) => call.kind === "start")).toEqual(
      new Call("start", 90_000, "a", 0),
    );
  });

  it("user data is tried at most three times per visit", async () => {
    const rig = new Rig();
    for (let i = 0; i < 10; i++) {
      rig.server.userDataQueue.push(failure(errorOf("Timeout")));
    }
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a");
    await rig.at(300_000);
    expect(rig.kinds().filter((kind) => kind === "userdata").length).toBe(3);
    expect(rig.calls.every((call) => call.kind !== "start")).toBe(true);
  });

  it("a 401 stops all reporting for the run", async () => {
    const rig = new Rig();
    rig.server.userDataQueue.push(failure(errorOf("SessionExpired")));
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a");
    await rig.at(30_000);
    rig.reporter.leave();
    rig.reporter.sittingStarted(2);
    rig.visit(2, "b");
    await rig.at(200_000);
    expect(rig.kinds()).toEqual(["userdata"]);
  });

  it("a Stopped that never returns times out at 5 s and the next Playing still goes out after it", async () => {
    const rig = new Rig();
    rig.server.stopHangs = true;
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a");
    await rig.at(31_000);
    rig.reporter.leave();
    rig.visit(1, "b", { block: 1 });
    await rig.at(35_999);
    expect(rig.kinds()).toEqual(["userdata", "start", "stopped"]);
    await rig.at(36_000);
    expect(rig.kinds()).toEqual([
      "userdata",
      "start",
      "stopped",
      "userdata",
      "start",
    ]);
    expect(last(rig.calls)).toEqual(new Call("start", 36_000, "b", 0));
    expect(rig.lines.some((line) => line === "report error kind=timeout")).toBe(
      true,
    );
  });

  it("leave stall and resume queued behind a hung call keep their own timestamps", async () => {
    const rig = new Rig();
    rig.server.progressHangs = true;
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a", { runtime: 65_500 });
    await rig.at(40_000); // start went out at 30 s
    rig.reporter.stall();
    await rig.at(50_000);
    rig.reporter.resumed();
    await rig.at(61_000); // the 60 s progress hangs until 65 s
    rig.reporter.stall();
    await rig.at(62_000);
    rig.reporter.resumed();
    await rig.at(70_000);
    rig.reporter.leave();
    await rig.at(80_000);
    // watched = 70 - 10 - 1 = 59 s >= 0.9 x 65.5 s: judged at the events own times
    expect(rig.calls.filter((call) => call.kind === "played").length).toBe(1);
    expect(last(rig.calls)).toEqual(new Call("stopped", 70_000, "a", 0, true));
  });

  it("abort after a join that ran out of time sends nothing more, not even the queued Stopped", async () => {
    const rig = new Rig();
    rig.server.progressHangs = true;
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a", { runtime: 3_600_000 });
    await rig.at(61_000); // the 60 s progress hangs until 65 s
    const join = rig.reporter.closeAndJoin(1000);
    await rig.at(62_000);
    await join;
    rig.reporter.abort();
    await rig.at(90_000);
    expect(rig.calls.some((call) => call.kind === "stopped")).toBe(false);
  });

  it("without abort, the same queued Stopped goes out after the hung call", async () => {
    const rig = new Rig();
    rig.server.progressHangs = true;
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a", { runtime: 3_600_000 });
    await rig.at(61_000);
    const join = rig.reporter.closeAndJoin(1000);
    await rig.at(62_000);
    await join;
    await rig.at(90_000);
    expect(rig.calls.some((call) => call.kind === "stopped")).toBe(true);
  });

  it("abort also stops the next call of an event already being handled", async () => {
    const rig = new Rig();
    rig.server.playedHangs = true;
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a", { runtime: 35_000 });
    await rig.at(40_000); // started at 30 s, now past 90 % of the runtime
    const join = rig.reporter.closeAndJoin(1000); // Close: mark played (hangs), then Stopped
    await rig.at(41_000);
    await join;
    rig.reporter.abort();
    await rig.at(120_000);
    expect(rig.calls.map((call) => call.kind)).toContain("played");
    expect(rig.calls.some((call) => call.kind === "stopped")).toBe(false);
  });

  it("without abort, the same Close goes on to Stopped after the hung mark", async () => {
    const rig = new Rig();
    rig.server.playedHangs = true;
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a", { runtime: 35_000 });
    await rig.at(40_000);
    const join = rig.reporter.closeAndJoin(1000);
    await rig.at(41_000);
    await join;
    await rig.at(120_000);
    expect(rig.calls.some((call) => call.kind === "stopped")).toBe(true);
  });

  it("a 401 of the HttpUnauthorized kind halts reporting too", async () => {
    const rig = new Rig();
    rig.server.userDataQueue.push(failure(errorOf("HttpUnauthorized")));
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a");
    await rig.at(300_000);
    expect(rig.kinds()).toEqual(["userdata"]);
  });

  it("a 401 after Playing was sent halts check-ins and the final Stopped", async () => {
    const rig = new Rig();
    rig.server.progressResult = failure(errorOf("SessionExpired"));
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a");
    await rig.at(60_000);
    rig.reporter.leave();
    rig.reporter.sittingStarted(2);
    rig.visit(2, "b");
    await rig.at(300_000);
    expect(rig.kinds()).toEqual(["userdata", "start", "progress"]);
  });

  it("log lines carry only numbers and labels", async () => {
    const rig = new Rig();
    rig.server.set(userItemState(5_000n, false));
    rig.server.userDataQueue.push(failure(errorOf("Timeout")));
    rig.reporter.sittingStarted(1);
    rig.visit(1, "secret-item-id", { runtime: 60_000 });
    await rig.at(60_000);
    await rig.at(90_000);
    await rig.at(120_000);
    rig.reporter.leave();
    await rig.at(123_000);
    const shape =
      /^report (start|progress|stop|played|error)( [a-z]+=[a-z0-9]+)*$/;
    expect(rig.lines.length > 0).toBe(true);
    rig.lines.forEach((line) => {
      expect(shape.test(line)).toBe(true);
    });
    const kinds = new Set(rig.lines.map((line) => line.split(" ")[1]));
    expect(kinds).toEqual(
      new Set(["error", "start", "progress", "played", "stop"]),
    );
  });

  it("close sends the final Stopped and ignores later events", async () => {
    const rig = new Rig();
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a");
    await rig.at(30_000);
    rig.reporter.close();
    await rig.at(30_000);
    expect(rig.kinds()).toEqual(["userdata", "start", "stopped"]);
    rig.visit(1, "b", { block: 1 });
    await rig.at(200_000);
    expect(rig.calls.length).toBe(3);
  });
});
