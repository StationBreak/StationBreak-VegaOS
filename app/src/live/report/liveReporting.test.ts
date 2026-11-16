// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { mediaSourceId, playSessionId } from "@stationbreak/core/src/model/ids";
import { LiveReporting, type ReportFacts } from "./liveReporting";
import { Rig } from "./reporterRig";

const ITEM = "aaaaaaaabbbbbbbbccccccccdddddddd";
const OTHER = "11111111222222223333333344444444";

const facts = (runtime: number | null = 45 * 60_000): ReportFacts => ({
  sourceId: mediaSourceId("src1"),
  playSessionId: playSessionId("ps1"),
  playMethod: "Transcode",
  runtime,
});

beforeEach(() => {
  jest.useFakeTimers({ now: 0 });
});

afterEach(() => {
  jest.useRealTimers();
});

describe("LiveReporting", () => {
  it("reports a block that plays after the dwell, then Progress, then Stopped on leave", async () => {
    const rig = new Rig();
    const live = new LiveReporting(rig.reporter);
    live.start();
    live.tuned(7, 0, ITEM, 120_000);
    live.described(facts());
    live.playing();
    await rig.at(29_999);
    expect(rig.kinds()).toEqual([]);
    await rig.at(30_000);
    expect(rig.kinds()).toEqual(["userdata", "start"]);
    await rig.at(60_000);
    expect(rig.kinds()).toEqual(["userdata", "start", "progress"]);
    live.leave();
    await rig.at(60_001);
    expect(rig.kinds()).toEqual(["userdata", "start", "progress", "stopped"]);
    expect(rig.calls[3].failed).toBe(true);
    // Always the safe position (the item's resume point, 0 here), never the real one.
    expect(rig.calls.map((c) => c.posMs).filter((p) => p >= 0)).toEqual([
      0, 0, 0,
    ]);
  });

  it("reports nothing for a stream without facts (synthetic) or a block that never plays", async () => {
    const rig = new Rig();
    const live = new LiveReporting(rig.reporter);
    live.start();
    live.tuned(7, 0, ITEM, 0);
    live.described(undefined);
    live.playing();
    await rig.at(100_000);
    live.tuned(8, 0, OTHER, 0);
    live.described(facts());
    await rig.at(200_000);
    live.leave();
    await rig.at(200_001);
    expect(rig.kinds()).toEqual([]);
  });

  it("a flip before the dwell reports nothing", async () => {
    const rig = new Rig();
    const live = new LiveReporting(rig.reporter);
    live.start();
    live.tuned(7, 0, ITEM, 0);
    live.described(facts());
    live.playing();
    await rig.at(10_000);
    live.tuned(8, 0, OTHER, 0);
    live.described(facts());
    live.playing();
    await rig.at(30_000);
    // The sitting is 30 s old, so the new block is reported at once; the flipped-past one never is.
    expect(rig.calls.map((c) => c.item)).toEqual([OTHER, OTHER]);
  });

  it("a failed play and its retry stay one visit", async () => {
    const rig = new Rig();
    const live = new LiveReporting(rig.reporter);
    live.start();
    live.tuned(7, 0, ITEM, 0);
    live.described(facts());
    live.playing();
    await rig.at(40_000);
    live.failed();
    await rig.at(50_000);
    live.playing();
    await rig.at(70_000);
    expect(rig.kinds()).toEqual(["userdata", "start", "progress"]);
  });

  it("marks an item played once 90% of it is watched", async () => {
    const rig = new Rig();
    const live = new LiveReporting(rig.reporter);
    live.start();
    live.tuned(7, 0, ITEM, 0);
    live.described(facts(10 * 60_000));
    live.playing();
    await rig.at(540_000);
    expect(rig.kinds()).toContain("played");
  });

  it("close leaves the visit and sends its Stopped", async () => {
    const rig = new Rig();
    const live = new LiveReporting(rig.reporter);
    live.start();
    live.tuned(7, 0, ITEM, 0);
    live.described(facts());
    live.playing();
    await rig.at(31_000);
    live.close();
    await rig.at(32_000);
    expect(rig.kinds()).toEqual(["userdata", "start", "stopped"]);
  });

  it("closeAndJoin sends the Stopped before it resolves, so a sign-out after it sends nothing more", async () => {
    const rig = new Rig();
    const live = new LiveReporting(rig.reporter);
    live.start();
    live.tuned(7, 0, ITEM, 0);
    live.described(facts());
    live.playing();
    await rig.at(31_000);
    let joined = false;
    const join = live.closeAndJoin(2000).then(() => {
      joined = true;
    });
    await rig.at(32_000);
    await join;
    expect(joined).toBe(true);
    expect(rig.kinds()).toEqual(["userdata", "start", "stopped"]);
    await rig.at(100_000);
    expect(rig.kinds()).toEqual(["userdata", "start", "stopped"]);
    await new LiveReporting(null).closeAndJoin(2000);
  });

  it("an item id that is not one is not reported, and a null reporter does nothing", async () => {
    const rig = new Rig();
    const live = new LiveReporting(rig.reporter);
    live.start();
    live.tuned(7, 0, "../not-an-id", 0);
    live.described(facts());
    live.playing();
    await rig.at(100_000);
    expect(rig.kinds()).toEqual([]);
    const none = new LiveReporting(null);
    none.start();
    none.tuned(7, 0, ITEM, 0);
    none.described(facts());
    none.playing();
    none.failed();
    none.close();
  });
});
