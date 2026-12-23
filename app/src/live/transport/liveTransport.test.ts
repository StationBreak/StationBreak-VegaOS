// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { LiveTransport, type TransportAction } from "./liveTransport";
import type { AiringBlock } from "./transportMath";

// A 60-minute block from T0 with media starting at 0.
const T0 = 1_762_578_000_000;
const MIN = 60_000;
const block = (over: Partial<AiringBlock> = {}): AiringBlock => ({
  startMs: T0,
  endMs: T0 + 60 * MIN,
  itemId: "aaaaaaaabbbbbbbbccccccccdddddddd",
  mediaStartOffsetMs: 0,
  ...over,
});
const kinds = (actions: TransportAction[]) => actions.map((a) => a.kind);
const now = T0 + 20 * MIN;

describe("LiveTransport", () => {
  // The Live button (Fire TransportOp.GoLive): live from paused or behind, nothing while live.
  it("goLive returns a paused or behind viewer to live, and does nothing while live", () => {
    const t = new LiveTransport(block());
    expect(kinds(t.goLive())).toEqual([]);
    t.pause(now, 20 * MIN);
    expect(kinds(t.goLive())).toEqual(["goLive"]);
    expect(t.paused).toBe(false);
    expect(t.behind).toBe(false);
    expect(kinds(t.goLive())).toEqual([]);
  });

  it("a paused picture stepped to live is sought there and stays paused (Fire `settle`)", () => {
    const t = new LiveTransport(block());
    t.pause(now, 20 * MIN);
    // A minute on, two steps ahead reach live.
    for (const at of [
      MIN,
      MIN + 100,
      MIN + 200,
      MIN + 300,
      MIN + 400,
      MIN + 500,
      MIN + 600,
    ]) {
      t.stepKey("ahead", now + at, 20 * MIN);
    }
    const settled = [
      ...t.stepReleased(now + MIN + 700),
      ...t.tick(now + MIN + 10_000, 20 * MIN),
    ];
    expect(kinds(settled)).toEqual(["seek"]);
    expect(t.paused).toBe(true);
  });

  it("steps that reach live take the strip down at once", () => {
    const t = new LiveTransport(block());
    t.stepKey("back", now, 20 * MIN);
    t.stepReleased(now + 600);
    t.stepKey("ahead", now + 1_000, 20 * MIN - 10_000);
    const settled = [
      ...t.stepReleased(now + 1_600),
      ...t.tick(now + 2_600, 20 * MIN),
    ];
    expect(kinds(settled)).toEqual(["goLive"]);
    expect(t.visible(now + 2_600)).toBe(false);
  });

  it("goLive from a paused picture says it was paused, and takes the strip down", () => {
    const t = new LiveTransport(block());
    t.pause(now, 20 * MIN);
    expect(t.goLive()).toEqual([{ kind: "goLive", wasPaused: true }]);
    expect(t.visible(now)).toBe(false);
  });

  // The Fire's BehindPlay.act: Toggle flips, Play only resumes a paused picture, Pause only pauses a playing one.
  it("play resumes only a paused picture, and pause pauses only a playing one", () => {
    const t = new LiveTransport(block());
    expect(kinds(t.play(now, 20 * MIN))).toEqual([]);
    expect(t.paused).toBe(false);
    expect(kinds(t.pause(now, 20 * MIN))).toEqual(["pause"]);
    expect(t.paused).toBe(true);
    expect(kinds(t.pause(now, 20 * MIN))).toEqual([]);
    expect(t.paused).toBe(true);
    expect(kinds(t.play(now + MIN, 20 * MIN))).toEqual(["resume"]);
    expect(t.paused).toBe(false);
    expect(kinds(t.play(now + MIN, 20 * MIN))).toEqual([]);
  });

  it("pauses, falls behind while the schedule runs, and plays on from the place", () => {
    const t = new LiveTransport(block());
    expect(t.behind).toBe(false);
    expect(t.line(now, null)).toBe("");
    expect(kinds(t.toggle(now, 20 * MIN))).toEqual(["pause"]);
    const later = now + 5 * MIN;
    expect(t.behindMs(later, null)).toBe(5 * MIN);
    expect(t.line(later, null)).toBe("Paused, 5 minutes behind");
    expect(kinds(t.toggle(later, 20 * MIN))).toEqual(["resume"]);
    expect(t.behindMs(later + MIN, null)).toBe(5 * MIN);
    expect(t.line(later, null)).toBe("5 minutes behind");
  });

  it("words the offset as Fire does: hours, minutes and seconds, each shown only when not zero, and nothing under a second", () => {
    const t = new LiveTransport(block());
    t.toggle(now, 20 * MIN);
    const line = (ms: number) => t.line(now + ms, null);
    expect(line(0)).toBe("Paused");
    expect(line(999)).toBe("Paused");
    expect(line(1000)).toBe("Paused, 1 second behind");
    expect(line(1_499)).toBe("Paused, 1 second behind");
    expect(line(20_000)).toBe("Paused, 20 seconds behind");
    expect(line(70_000)).toBe("Paused, 1 minute 10 seconds behind");
    expect(line(3_790_000)).toBe("Paused, 1 hour 3 minutes 10 seconds behind");
    t.toggle(now + 20_000, 20 * MIN);
    expect(t.line(now + 20_000, null)).toBe("20 seconds behind");
  });

  it("drops the words 4 s after play or a step, unless paused (Fire bannerLinger)", () => {
    const t = new LiveTransport(block());
    t.toggle(now, 20 * MIN);
    expect(t.line(now + MIN, null)).toBe("Paused, 1 minute behind");
    t.toggle(now + MIN, 20 * MIN);
    expect(t.line(now + MIN + 3_999, null)).toBe("1 minute behind");
    expect(t.line(now + MIN + 4_000, null)).toBe("");
    t.stepKey("back", now + 2 * MIN, null);
    t.stepReleased(now + 2 * MIN + 600);
    const settled = now + 2 * MIN + 600;
    expect(t.line(settled + 3_999, null)).not.toBe("");
    expect(t.line(settled + 4_000, null)).toBe("");
  });

  it("says where pending steps will land, before they seek", () => {
    const t = new LiveTransport(block());
    t.stepKey("back", now, 20 * MIN);
    expect(t.line(now, 20 * MIN)).toBe("10 seconds behind");
    t.stepKey("back", now + 900, 20 * MIN);
    // As of the first press, however long the later ones take.
    expect(t.line(now + 900, 20 * MIN)).toBe("20 seconds behind");
  });

  it("adds two back presses into one seek on release, and stops at the in-point", () => {
    const t = new LiveTransport(block());
    t.stepKey("back", now, 20 * MIN);
    t.stepKey("back", now + 100, 20 * MIN);
    expect(kinds(t.tick(now + 200, 20 * MIN))).toEqual([]);
    expect(t.stepReleased(now + 600)).toEqual([
      { kind: "seek", toMs: 20 * MIN - 20_000 },
    ]);
    expect(t.behind).toBe(true);
    const early = new LiveTransport(block());
    early.stepKey("back", T0 + 5_000, 5_000);
    expect(early.stepReleased(T0 + 6_000)).toEqual([{ kind: "seek", toMs: 0 }]);
    const split = new LiveTransport(block({ mediaStartOffsetMs: 30 * MIN }));
    split.stepKey("back", T0 + 1_000, 30 * MIN + 1_000);
    expect(split.stepReleased(T0 + 2_000)).toEqual([
      { kind: "seek", toMs: 30 * MIN },
    ]);
  });

  it("does nothing ahead while live, goes live at the clamp, and steps 30 s while far behind", () => {
    const t = new LiveTransport(block());
    expect(t.stepKey("ahead", now, 20 * MIN)).toEqual([]);
    t.toggle(now, 20 * MIN);
    t.toggle(now + 20_000, 20 * MIN);
    t.stepKey("ahead", now + 20_000, 20 * MIN);
    expect(kinds(t.stepReleased(now + 20_500))).toEqual(["goLive"]);
    expect(t.behind).toBe(false);
    const far = new LiveTransport(block());
    far.toggle(now, 20 * MIN);
    far.stepKey("ahead", now + 10 * MIN, 20 * MIN);
    expect(far.stepReleased(now + 10 * MIN + 500)).toEqual([
      { kind: "seek", toMs: 20 * MIN + 30_000 },
    ]);
    expect(far.paused).toBe(true);
  });

  it("catches up when a behind play reaches the cut, never while paused or live", () => {
    const t = new LiveTransport(block());
    t.toggle(now, 20 * MIN);
    t.toggle(now + 5 * MIN, 20 * MIN);
    expect(t.tick(T0 + 60 * MIN, 55 * MIN)).toEqual([]);
    expect(kinds(t.tick(T0 + 65 * MIN, 60 * MIN))).toEqual(["catchUp"]);
    const paused = new LiveTransport(block());
    paused.toggle(now, 20 * MIN);
    expect(paused.tick(T0 + 90 * MIN, null)).toEqual([]);
    expect(new LiveTransport(block()).tick(T0 + 59 * MIN, 59 * MIN)).toEqual(
      [],
    );
  });
});
