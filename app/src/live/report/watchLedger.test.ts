// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { reportingConfig } from "./reportingConfig";
import {
  type AiringKey,
  type MediaSpan,
  type WatchSnapshot,
  WatchLedger,
} from "./watchLedger";

/** The interval tables: times are wall minutes from a zero origin, `fromMs` and positions are media time. */
describe("WatchLedger", () => {
  const t0 = 0;
  const a: AiringKey = {
    channelId: { idKind: "ChannelId", value: "c1" },
    blockStartMs: 0,
    itemId: { idKind: "ItemId", value: "a" },
  };
  const b: AiringKey = {
    channelId: { idKind: "ChannelId", value: "c1" },
    blockStartMs: 0,
    itemId: { idKind: "ItemId", value: "b" },
  };

  function min(m: number): number {
    return t0 + m * 60_000;
  }

  function media(m: number): number {
    return m * 60_000;
  }

  function ledger(): WatchLedger {
    return new WatchLedger(reportingConfig());
  }

  function enterAt(
    l: WatchLedger,
    key: AiringKey,
    atMin: number,
    fromMin: number,
  ): void {
    l.enter(key, min(atMin), media(fromMin));
  }

  it("live viewing counts wall time as before", () => {
    const l = ledger();
    enterAt(l, a, 0, 30);
    l.leave(min(10));
    expect(l.watched(a, min(10))).toBe(10 * 60_000);
  });

  it("the open interval counts up to now", () => {
    const l = ledger();
    enterAt(l, a, 0, 30);
    expect(l.watched(a, min(4))).toBe(4 * 60_000);
  });

  it("rewatching after going back counts once", () => {
    const l = ledger();
    enterAt(l, a, 0, 0);
    l.seeking(min(10));
    l.seeked(min(10), media(8));
    l.leave(min(14));
    expect(l.watched(a, min(14))).toBe(12 * 60_000);
  });

  it("skipping ahead counts nothing", () => {
    const l = ledger();
    enterAt(l, a, 0, 0);
    l.seeking(min(1));
    l.seeked(min(1), media(6));
    l.leave(min(2));
    expect(l.watched(a, min(2))).toBe(2 * 60_000);
  });

  it("a seeks rebuffer counts nothing", () => {
    const l = ledger();
    enterAt(l, a, 0, 0);
    l.seeking(min(5));
    l.seeked(min(7), media(8));
    l.leave(min(10));
    expect(l.watched(a, min(10))).toBe(8 * 60_000);
  });

  it("a seek back over watched time closes at the players own position so it counts once", () => {
    const l = ledger();
    enterAt(l, a, 0, 0);
    // The player runs 2 s behind the derived position: at minute 10 it is at 9:58, and the seek closes there.
    l.seeking(min(10), media(10) - 2_000);
    l.seeked(min(10), media(8));
    l.leave(min(11));
    // 0 to 9:58, then 8:00 to 9:00 again, already watched: never the 2 s the player had not reached.
    expect(l.watched(a, min(11))).toBe(10 * 60_000 - 2_000);
  });

  it("exact stop positions win over derived ones", () => {
    const l = ledger();
    enterAt(l, a, 0, 0);
    l.stall(min(10), media(9));
    l.resumed(min(11));
    l.leave(min(12));
    expect(l.watched(a, min(12))).toBe(10 * 60_000);

    const p = ledger();
    enterAt(p, a, 0, 0);
    p.pause(min(5), media(4.5));
    expect(p.watched(a, min(5))).toBe(4.5 * 60_000);
    p.unpause(min(6));
    p.leave(min(7));
    expect(p.watched(a, min(7))).toBe(5.5 * 60_000);
  });

  it("a pause counts nothing", () => {
    const l = ledger();
    enterAt(l, a, 0, 0);
    l.pause(min(5));
    l.unpause(min(15));
    l.leave(min(20));
    expect(l.watched(a, min(20))).toBe(10 * 60_000);
  });

  it("a stall resumed while paused counts nothing", () => {
    const l = ledger();
    enterAt(l, a, 0, 0);
    l.pause(min(5));
    l.stall(min(6));
    l.resumed(min(7));
    l.leave(min(20));
    expect(l.watched(a, min(20))).toBe(5 * 60_000);
  });

  it("a retry at the place counts the gap as nothing", () => {
    const l = ledger();
    enterAt(l, a, 0, 0);
    l.stall(min(5));
    l.resumed(min(6), media(5));
    l.leave(min(10));
    expect(l.watched(a, min(10))).toBe(9 * 60_000);
  });

  it("flipping away and back unites the intervals", () => {
    const l = ledger();
    enterAt(l, a, 0, 10);
    enterAt(l, b, 5, 0);
    enterAt(l, a, 10, 12);
    l.leave(min(15));
    expect(l.watched(a, min(15))).toBe(7 * 60_000);
  });

  it("mark is due on the union", () => {
    const l = ledger();
    enterAt(l, a, 0, 0);
    l.seeking(min(10));
    l.seeked(min(10), 0);
    l.seeking(min(20));
    l.seeked(min(20), 0);
    expect(l.watched(a, min(30))).toBe(10 * 60_000);
    expect(l.markDue(a, 20 * 60_000, min(30))).toBe(false);
    expect(l.watched(a, min(38))).toBe(18 * 60_000);
    expect(l.markDue(a, 20 * 60_000, min(38))).toBe(true);
  });

  it("intervals are clipped at zero", () => {
    const l = ledger();
    enterAt(l, a, 0, 0);
    l.seeking(min(1));
    l.seeked(min(1), -5_000);
    l.leave(min(2));
    expect(l.watched(a, min(2))).toBe(1 * 60_000);
  });

  it("an exact position below where the span began drops the span and never over-counts", () => {
    const l = ledger();
    enterAt(l, a, 0, 30);
    l.stall(min(5), media(20));
    l.leave(min(6));
    expect(l.watched(a, min(6))).toBe(0);
  });

  it("a seek during a pause counts only the time played before and after", () => {
    const l = ledger();
    enterAt(l, a, 0, 0);
    l.pause(min(4), media(4));
    l.seeking(min(5));
    l.seeked(min(6), media(1));
    l.unpause(min(7));
    l.leave(min(10));
    // 0-4 before the pause, then 1-4 again after the seek and the unpause: all already watched, so 4 in all.
    expect(l.watched(a, min(10))).toBe(4 * 60_000);
  });

  it("a stall during a seek then resumed runs from where the seek landed", () => {
    const l = ledger();
    enterAt(l, a, 0, 0);
    l.seeking(min(2));
    l.stall(min(3), null);
    l.seeked(min(4), media(1));
    l.resumed(min(5), null);
    l.leave(min(8));
    // 0-2 before the seek, then 1-4 once the stall is over: 1-2 is already watched, so 4 in all.
    expect(l.watched(a, min(8))).toBe(4 * 60_000);
  });

  it("anExactPositionAheadOfTheDerivedOneIsClamped", () => {
    const l = ledger();
    enterAt(l, a, 0, 0);
    l.stall(min(5), media(7));
    l.leave(min(6));
    // Never over-count: the player cannot have played more than the wall time since the span began.
    expect(l.watched(a, min(6))).toBe(5 * 60_000);
  });

  // A kept place carries its airing's watched time across a screen stop (spec 20, ADR-0021 5).

  it("aSnapshotClosesTheOpenInterval", () => {
    const l = ledger();
    enterAt(l, a, 0, 0);
    l.seeking(min(4));
    l.seeked(min(4), media(10));
    const snap = l.snapshot(a, min(7));
    const spans: MediaSpan[] = [
      { startMs: 0, endMs: media(4) },
      { startMs: media(10), endMs: media(13) },
    ];
    const expected: WatchSnapshot = { key: a, spans, marked: false };
    expect(snap).toEqual(expected);
    // The snapshot is a copy: the ledger runs on as it was.
    expect(l.watched(a, min(10))).toBe(10 * 60_000);
    expect(l.snapshot(b, min(7))).toBeNull();
  });

  it("aSeedIsUnitedWithLaterViewing", () => {
    const l = ledger();
    const spans: MediaSpan[] = [{ startMs: 0, endMs: media(10) }];
    l.seed({ key: a, spans, marked: false });
    enterAt(l, a, 0, 10);
    l.leave(min(5));
    expect(l.watched(a, min(5))).toBe(15 * 60_000);
  });

  it("aSeededMarkIsKept", () => {
    const l = ledger();
    const spans: MediaSpan[] = [{ startMs: 0, endMs: media(30) }];
    l.seed({ key: a, spans, marked: true });
    expect(l.isMarked(a)).toBe(true);
    expect(l.markDue(a, 30 * 60_000, min(0))).toBe(false);
    expect(l.snapshot(a, min(0))?.marked).toBe(true);
  });
});
