// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { reportingConfig } from "./reportingConfig";
import { Call, Rig, key } from "./reporterRig";
import { WatchLedger } from "./watchLedger";

beforeEach(() => {
  jest.useFakeTimers({ now: 0 });
});

afterEach(() => {
  jest.useRealTimers();
});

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

/** The call at [index], as Kotlin `calls[index]`, for the two indexed checks below. */
function callAt(calls: readonly Call[], index: number): Call {
  const call = calls[index];
  if (call === undefined) throw new Error(`no call at ${index}`);
  return call;
}

describe("PlaybackReporterLifecycle", () => {
  it("a leave then a visit to another airing sends Stopped for the first then Playing for the second", async () => {
    const rig = new Rig();
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a");
    await rig.at(31_000);
    rig.reporter.leave();
    await rig.at(32_000);
    rig.visit(1, "b", { block: 1 });
    await rig.at(32_000);
    expect(rig.kinds()).toEqual([
      "userdata",
      "start",
      "stopped",
      "userdata",
      "start",
    ]);
    expect(callAt(rig.calls, 2).item).toBe("a");
    expect(callAt(rig.calls, 4).item).toBe("b");
  });

  it("a leave sends Stopped at once", async () => {
    const rig = new Rig();
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a");
    await rig.at(31_000);
    rig.reporter.leave();
    await rig.at(31_000);
    expect(last(rig.calls)).toEqual(new Call("stopped", 31_000, "a", 0, true));
  });

  it("closeAndJoin sends the final Stopped even when the scope is cancelled right after", async () => {
    const rig = new Rig();
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a");
    await rig.at(31_000);
    const job = rig.reporter.closeAndJoin();
    await jest.advanceTimersByTimeAsync(0);
    await job;
    expect(last(rig.kinds())).toBe("stopped");
  });

  it("closeAndJoin cuts a hung call at its limit", async () => {
    const rig = new Rig();
    rig.server.stopHangs = true;
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a");
    await rig.at(31_000);
    let completed = false;
    void rig.reporter.closeAndJoin(1_000).then(() => {
      completed = true;
    });
    await rig.at(31_999);
    expect(completed).toBe(false);
    await rig.at(32_000);
    expect(completed).toBe(true);
  });

  it("a call that throws is logged and the next tick still reports", async () => {
    const rig = new Rig();
    rig.server.userDataThrows = true;
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a");
    await rig.at(30_000);
    rig.server.userDataThrows = false;
    await rig.at(60_000);
    expect(rig.lines.includes("report error kind=exception")).toBe(true);
    expect(single(rig.calls, (call) => call.kind === "start")).toEqual(
      new Call("start", 60_000, "a", 0),
    );
  });

  it("dwell is what is left of startAfter since the sitting began", () => {
    const ledger = new WatchLedger(reportingConfig());
    const t0 = 0;
    ledger.sittingStarted(1, t0);
    expect(ledger.dwell(1, t0)).toBe(30_000);
    expect(ledger.dwell(1, t0 + 20_000)).toBe(10_000);
    expect(ledger.dwell(1, t0 + 30_000)).toBe(0);
    expect(ledger.dwell(1, t0 + 90_000)).toBe(0);
    expect(ledger.dwell(2, t0 + 90_000)).toBe(30_000);
  });

  it("entering a later block of a channel drops its earlier blocks", () => {
    const ledger = new WatchLedger(reportingConfig());
    const t0 = 0;
    ledger.enter(key("a", 0, "c1"), t0, 0);
    ledger.enter(key("a", 0, "c2"), t0, 0);
    expect(ledger.size).toBe(2);
    ledger.enter(key("b", 1, "c1"), t0, 0);
    expect(ledger.size).toBe(2);
    expect(ledger.watched(key("a", 0, "c1"), t0)).toBe(0);
  });

  it("the ledger never holds more than its cap", () => {
    const ledger = new WatchLedger(reportingConfig());
    const t0 = 0;
    for (let i = 0; i < WatchLedger.MAX_ENTRIES + 50; i++) {
      ledger.enter(key("a", 0, `c${i}`), t0, 0);
    }
    expect(ledger.size).toBe(WatchLedger.MAX_ENTRIES);
  });

  it("reopen takes a closed reporter back, its Close still queued or not, but never an aborted one", async () => {
    const rig = new Rig();
    rig.reporter.sittingStarted(1);
    rig.visit(1, "a".repeat(32));
    rig.reporter.close();
    rig.reporter.reopen();
    rig.reporter.sittingStarted(2);
    rig.visit(2, "b".repeat(32));
    await rig.at(30_000);
    expect(rig.kinds()).toEqual(["userdata", "start"]);
    rig.reporter.abort();
    rig.reporter.reopen();
    rig.visit(2, "c".repeat(32));
    await rig.at(100_000);
    expect(rig.kinds()).toEqual(["userdata", "start"]);
  });
});
