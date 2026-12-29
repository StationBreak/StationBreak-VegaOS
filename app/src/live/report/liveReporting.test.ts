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

const last = <T>(items: T[]): T => items[items.length - 1];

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
    live.newSitting();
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
    live.newSitting();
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

  it("gives the open block's watched time to keep, and none for another block", async () => {
    const rig = new Rig();
    const live = new LiveReporting(rig.reporter);
    live.newSitting();
    live.tuned(7, 0, ITEM, 0);
    live.described(facts());
    live.playing(0);
    await rig.at(60_000);
    const kept = live.kept(60_000);
    expect(kept?.key.itemId.value).toBe(ITEM);
    expect(kept?.spans).toEqual([expect.anything()]);
    live.tuned(8, 90_000, OTHER, 0);
    expect(live.kept(60_000)).toBeNull();
  });

  it("a flip before the dwell reports nothing", async () => {
    const rig = new Rig();
    const live = new LiveReporting(rig.reporter);
    live.newSitting();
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
    live.newSitting();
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
    live.newSitting();
    live.tuned(7, 0, ITEM, 0);
    live.described(facts(10 * 60_000));
    live.playing();
    await rig.at(540_000);
    expect(rig.kinds()).toContain("played");
  });

  it("close leaves the visit and sends its Stopped", async () => {
    const rig = new Rig();
    const live = new LiveReporting(rig.reporter);
    live.newSitting();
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
    live.newSitting();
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
    live.newSitting();
    live.tuned(7, 0, "../not-an-id", 0);
    live.described(facts());
    live.playing();
    await rig.at(100_000);
    expect(rig.kinds()).toEqual([]);
    const none = new LiveReporting(null);
    none.newSitting();
    none.tuned(7, 0, ITEM, 0);
    none.described(facts());
    none.playing();
    none.failed();
    none.close();
  });

  describe("pause and seek (#87, ADR-0021)", () => {
    /** A started visit on an item of `runtime`, playing from 0 at time 0. */
    function started(runtime: number | null = 45 * 60_000) {
      const rig = new Rig();
      const live = new LiveReporting(rig.reporter);
      live.newSitting();
      live.tuned(7, 0, ITEM, 0);
      live.described(facts(runtime));
      live.playing();
      return { rig, live };
    }

    it("a pause is reported as paused check-ins at the safe position, never the real one", async () => {
      const { rig, live } = started();
      await rig.at(30_000);
      live.paused(987_654);
      await rig.at(60_000);
      await rig.at(90_000);
      const progress = rig.calls.filter((c) => c.kind === "progress");
      expect(progress.map((c) => c.paused)).toEqual([true, true]);
      // The player's position (987654) goes to the ledger only: the server is told the safe position (0 here).
      expect(progress.map((c) => c.posMs)).toEqual([0, 0]);
      expect(rig.calls.map((c) => c.posMs)).not.toContain(987_654);
    });

    it("after pauseReportMax the check-ins go silent, and a play sends a fresh Start", async () => {
      const { rig, live } = started();
      await rig.at(30_000);
      live.paused(null);
      for (let t = 60_000; t <= 360_000; t += 30_000) await rig.at(t);
      const before = rig.calls.length;
      await rig.at(420_000);
      expect(rig.calls.length).toBe(before);
      live.unpaused();
      await rig.at(421_000);
      expect(rig.kinds().filter((k) => k === "start")).toHaveLength(2);
      await rig.at(450_000);
      expect(last(rig.calls).paused).toBe(false);
    });

    it("paused time is not watched time: a long pause does not mark the item played", async () => {
      const { rig, live } = started(100_000);
      await rig.at(30_000);
      live.paused(30_000);
      await rig.at(400_000);
      live.leave();
      await rig.at(401_000);
      expect(rig.kinds()).not.toContain("played");
    });

    it("the same minutes unpaused do count (the control for the pause test)", async () => {
      const { rig, live } = started(100_000);
      await rig.at(400_000);
      live.leave();
      await rig.at(401_000);
      expect(rig.kinds()).toContain("played");
    });

    it("a seek that never lands counts nothing for the gap", async () => {
      const { rig, live } = started(100_000);
      await rig.at(30_000);
      live.seeking(30_000, 0);
      await rig.at(300_000);
      live.leave();
      await rig.at(301_000);
      expect(rig.kinds()).not.toContain("played");
    });

    it("the time after a seek counts from where it landed, and a rewatch is not counted twice", async () => {
      const { rig, live } = started(100_000);
      await rig.at(30_000);
      live.seeking(30_000, 0);
      await rig.at(31_000);
      live.seeked(0);
      await rig.at(126_000);
      live.leave();
      await rig.at(127_000);
      // 0 to 30 s, then back to 0 and 95 s more: the union is 95 s of a 100 s item, over the 90% line (not 125 s).
      expect(rig.calls.filter((c) => c.kind === "played")).toHaveLength(1);
    });

    it("a seek that lands only up to 60 s after going back does not reach the 90% line", async () => {
      const { rig, live } = started(100_000);
      await rig.at(30_000);
      live.seeking(30_000, 0);
      await rig.at(31_000);
      live.seeked(0);
      await rig.at(91_000);
      live.leave();
      await rig.at(92_000);
      expect(rig.calls.filter((c) => c.kind === "played")).toEqual([]);
    });

    it("a seek that failed and was tried again still counts the play after the second landing", async () => {
      const { rig, live } = started(100_000);
      await rig.at(30_000);
      live.seeking(30_000, 0);
      await rig.at(31_000);
      live.failed();
      await rig.at(40_000);
      live.seeking(null, 0);
      await rig.at(41_000);
      // The screen's onPlaying: the play is reported first, then the landing.
      live.playing();
      live.seeked(0);
      await rig.at(141_000);
      live.leave();
      await rig.at(142_000);
      expect(rig.calls.filter((c) => c.kind === "played")).toHaveLength(1);
    });

    it("a seek made before the first picture moves where the block counts from, so the ledger is in the player's coordinates", async () => {
      const rig = new Rig();
      const live = new LiveReporting(rig.reporter);
      live.newSitting();
      live.tuned(7, 0, ITEM, 0);
      live.described(facts());
      await rig.at(5_000);
      // No picture yet, so no visit is open: the seek is aimed at 60 s of the item.
      live.seeking(null, 60_000);
      await rig.at(6_000);
      live.playing();
      live.seeked(60_000);
      await rig.at(16_000);
      const spans = rig.reporter.snapshot()?.spans ?? [];
      expect(spans).toHaveLength(1);
      expect(spans[0].startMs).toBeGreaterThanOrEqual(60_000);
      expect(spans[0].endMs).toBeLessThanOrEqual(71_000);
    });

    // #208: the ledger starts from the player's real position at the first picture, not the schedule's estimate.
    describe("the first picture starts the ledger at the player's real position (#208)", () => {
      /** A block tuned at `offsetMs`, with the picture arriving `late` ms after the tune. */
      async function tunedAndArrived(
        offsetMs: number,
        late: number,
        position: number | null,
      ) {
        const rig = new Rig();
        const live = new LiveReporting(rig.reporter);
        live.newSitting();
        live.tuned(7, 0, ITEM, offsetMs);
        live.described(facts());
        await rig.at(late);
        live.playing(position);
        return { rig, live };
      }

      it("a pause before the first picture no longer shifts the span ahead: it starts where the player is", async () => {
        // Tuned at 0, the picture arrives 40 s later (a pause the reporter never saw): the player is at 2 s.
        const { rig } = await tunedAndArrived(0, 40_000, 2_000);
        await rig.at(50_000);
        const spans = rig.reporter.snapshot()?.spans ?? [];
        expect(spans).toHaveLength(1);
        expect(spans[0].startMs).toBe(2_000);
        expect(spans[0].endMs).toBeLessThanOrEqual(12_000);
      });

      it("after a seek made before the first picture the span starts at the landing, not ahead of it by the latency", async () => {
        const rig = new Rig();
        const live = new LiveReporting(rig.reporter);
        live.newSitting();
        live.tuned(7, 0, ITEM, 0);
        live.described(facts());
        await rig.at(5_000);
        live.seeking(null, 60_000);
        await rig.at(11_000);
        // The player landed at 60.4 s; the schedule's estimate would have been 66 s.
        live.playing(60_400);
        await rig.at(21_000);
        const spans = rig.reporter.snapshot()?.spans ?? [];
        expect(spans).toHaveLength(1);
        expect(spans[0].startMs).toBe(60_400);
      });

      it("without a real position the schedule's estimate is used, as before", async () => {
        const { rig } = await tunedAndArrived(60_000, 5_000, null);
        await rig.at(15_000);
        const spans = rig.reporter.snapshot()?.spans ?? [];
        expect(spans[0].startMs).toBe(65_000);
      });

      it.each([Number.NaN, -1, Number.POSITIVE_INFINITY])(
        "a position that is not a usable number (%p) is not trusted: the estimate is used",
        async (bad) => {
          const { rig } = await tunedAndArrived(60_000, 5_000, bad);
          await rig.at(15_000);
          const spans = rig.reporter.snapshot()?.spans ?? [];
          expect(spans[0]?.startMs).toBe(65_000);
        },
      );

      it("the real position stays in the ledger: no server call ever carries it", async () => {
        const { rig, live } = await tunedAndArrived(0, 1_000, 987_654);
        await rig.at(31_000);
        await rig.at(61_000);
        live.leave();
        await rig.at(62_000);
        expect(rig.calls.length).toBeGreaterThan(0);
        // Nor does a log line (the reporter logs names and counts, never a position).
        expect(rig.lines.join("\n")).not.toContain("987654");
        // The server is told the safe position (the item's resume point, 0 here).
        const told = rig.calls.map((c) => c.posMs).filter((p) => p >= 0);
        expect(told.length).toBeGreaterThan(0);
        expect(told.every((p) => p === 0)).toBe(true);
      });

      it("a retry after a failed play counts from the retry's real position, not from the original tune", async () => {
        const { rig, live } = await tunedAndArrived(0, 1_000, 500);
        await rig.at(11_000);
        live.failed();
        await rig.at(21_000);
        // The retry's picture: the player is at 30 s (the failed one was retried from further on).
        live.playing(30_000);
        await rig.at(31_000);
        const spans = rig.reporter.snapshot()?.spans ?? [];
        const open = spans[spans.length - 1];
        expect(open.startMs).toBe(30_000);
        // The retry's real position is in the ledger only too: every call still says the safe position (0 here), and no
        // log line has it.
        await rig.at(61_000);
        live.leave();
        await rig.at(62_000);
        const told = rig.calls.map((c) => c.posMs).filter((p) => p >= 0);
        expect(told.length).toBeGreaterThan(0);
        expect(told.every((p) => p === 0)).toBe(true);
        expect(rig.lines.join("\n")).not.toMatch(/30000|30_000/);
      });
    });

    it("pause, seek and resume with no open visit do nothing", async () => {
      const rig = new Rig();
      const live = new LiveReporting(rig.reporter);
      live.newSitting();
      live.paused(null);
      live.seeking(null, 0);
      live.seeked(0);
      live.unpaused();
      await rig.at(100_000);
      expect(rig.kinds()).toEqual([]);
    });
  });
});
