// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  DEFAULT_STEP_TIMINGS,
  StepSettle,
  TransportMath,
  TransportView,
  returnTo,
} from "./transportMath";
import type { AiringBlock, Place, StepSettleTarget } from "./transportMath";

const MIN = 60_000;
const T0 = 1_800_000_000_000;
const CH7 = "CH7";

/** The block of minutes [startMin, endMin) from T0, with the media starting at [mediaStartMs] into the item. */
function program(
  startMin: number,
  endMin: number,
  itemId: number,
  mediaStartMs = 0,
): AiringBlock {
  return {
    startMs: T0 + startMin * MIN,
    endMs: T0 + endMin * MIN,
    itemId: String(itemId),
    mediaStartOffsetMs: mediaStartMs,
  };
}

/** The place arithmetic of pause and seek (spec 20, ADR-0021): all in media milliseconds. */
describe("TransportMath", () => {
  const block = program(0, 60, 1);

  it("backClampsAtTheInPoint", () => {
    const inPoint = TransportMath.inPointMs(block);
    expect(TransportMath.back(inPoint - 5_000, inPoint)).toBe(inPoint);
    expect(TransportMath.back(inPoint + 5_000, inPoint)).toBe(inPoint + 5_000);
  });

  it("backIsTheBlockStartNotTheJoinPoint", () => {
    // The viewer joined 30 minutes in, but back goes to the block's start (media 0), not to where they joined.
    const joinedAt = TransportMath.liveMs(block, T0 + 30 * MIN);
    expect(joinedAt).toBe(30 * MIN);
    const inPoint = TransportMath.inPointMs(block);
    expect(TransportMath.back(joinedAt - 10 * MIN - 30 * MIN, inPoint)).toBe(0);
    expect(TransportMath.back(-10 * MIN, inPoint)).toBe(0);
  });

  it("aheadClampsAtTheLesserOfLiveAndCut", () => {
    expect(TransportMath.ahead(25 * MIN, 20 * MIN, 60 * MIN)).toBe(20 * MIN);
    expect(TransportMath.ahead(70 * MIN, 80 * MIN, 60 * MIN)).toBe(60 * MIN);
    expect(TransportMath.ahead(10 * MIN, 20 * MIN, 60 * MIN)).toBe(10 * MIN);
  });

  it("reachesLiveOnlyWhenTheLiveClampHits", () => {
    expect(TransportMath.reachesLive(25 * MIN, 20 * MIN, 60 * MIN)).toBe(true);
    expect(TransportMath.reachesLive(20 * MIN, 20 * MIN, 60 * MIN)).toBe(true);
    expect(TransportMath.reachesLive(10 * MIN, 20 * MIN, 60 * MIN)).toBe(false);
    // The block has ended: live is past the cut, so the clamp is the cut and it is not live.
    expect(TransportMath.reachesLive(70 * MIN, 80 * MIN, 60 * MIN)).toBe(false);
  });

  it("behindIsNeverNegative", () => {
    expect(TransportMath.behindMs(20_000, 15_000)).toBe(5_000);
    expect(TransportMath.behindMs(15_000, 20_000)).toBe(0);
  });

  it("liveIsNotCappedAtTheCut", () => {
    expect(TransportMath.cutMs(block)).toBe(60 * MIN);
    expect(TransportMath.liveMs(block, T0 + 75 * MIN)).toBe(75 * MIN);
  });

  it("aSplitItemsInPointIsItsMediaStart", () => {
    const split = program(0, 30, 2, 40 * MIN);
    expect(TransportMath.inPointMs(split)).toBe(40 * MIN);
    expect(TransportMath.cutMs(split)).toBe(70 * MIN);
  });

  // The return rules (ADR-0021, amendment to ADR-0017, 2): a fresh sitting at the clock time, no drift.

  it("aPlaceWhoseBlockHasNotStartedIsDropped", () => {
    // Paused in a sitting running 5 minutes ahead, on a block that starts at minute 60; back at minute 58.
    const later = program(60, 120, 2);
    expect(
      returnTo({ channel: CH7, block: later, mediaMs: MIN }, T0 + 58 * MIN),
    ).toBeNull();
  });

  it("aPlaceAheadOfLiveIsClampedToLive", () => {
    const place: Place = { channel: CH7, block, mediaMs: 25 * MIN };
    expect(returnTo(place, T0 + 20 * MIN)).toEqual({
      ...place,
      mediaMs: 20 * MIN,
    });
  });

  it("aPlaceInAnEndedBlockIsKeptBehind", () => {
    const place: Place = { channel: CH7, block, mediaMs: 50 * MIN };
    expect(returnTo(place, T0 + 90 * MIN)).toEqual(place);
    // Behind on a block still on air is kept too.
    const behind: Place = { channel: CH7, block, mediaMs: 10 * MIN };
    expect(returnTo(behind, T0 + 30 * MIN)).toEqual(behind);
  });

  it("aPlaceAtTheCutIsDropped", () => {
    expect(
      returnTo({ channel: CH7, block, mediaMs: 60 * MIN }, T0 + 90 * MIN),
    ).toBeNull();
    expect(
      returnTo({ channel: CH7, block, mediaMs: 61 * MIN }, T0 + 90 * MIN),
    ).toBeNull();
  });
});

/** The "N min behind" the transport strip shows is [TransportView.behindMs] read at the clock's time (spec 20). */
describe("TransportView", () => {
  function view(paused: boolean, seeking = false): TransportView {
    return new TransportView({
      paused,
      seeking,
      seekable: true,
      visible: true,
      mediaMs: 10 * MIN,
      targetMs: null,
      asOfMs: T0,
      blockStartMs: T0 - 15 * MIN,
      inPointMs: 0,
      cutMs: 60 * MIN,
      driftMs: 0,
    });
  }

  it("behindGrowsWhilePausedAndHoldsWhilePlayingBehind", () => {
    // At T0 live is 15 min into the block and the picture sits at 10 min: 5 min behind.
    const paused = view(true);
    expect(paused.behindMs(T0)).toBe(5 * MIN);
    expect(paused.behindMs(T0 + 5 * MIN)).toBe(10 * MIN);
    const playing = view(false);
    expect(playing.behindMs(T0)).toBe(5 * MIN);
    expect(playing.behindMs(T0 + 5 * MIN)).toBe(5 * MIN);
  });

  it("behindHoldsStillWhileSeekingAndIsNeverNegative", () => {
    const seeking = view(false, true);
    expect(seeking.behindMs(T0 + 5 * MIN)).toBe(10 * MIN);
    expect(view(true).behindMs(T0 - 20 * MIN)).toBe(0);
  });
});

/** The Back and Ahead settle (spec 20): the flip's rule (#430, R55) on a clock the test moves. */
describe("StepSettle", () => {
  let now = 0;
  let settle = new StepSettle(DEFAULT_STEP_TIMINGS, () => now);

  beforeEach(() => {
    now = 0;
    settle = new StepSettle(DEFAULT_STEP_TIMINGS, () => now);
  });

  function at(ms: number): StepSettle {
    now = ms;
    return settle;
  }

  function target(toMs: number, live: boolean): StepSettleTarget {
    return { toMs, live };
  }

  it("whileTheKeyIsDownOnlyTheReleaseFallbackSettles", () => {
    expect(at(0).key(false, 0)).toBe(true);
    settle.aim(-10_000, false);
    expect(settle.dueAtMs).toBe(1_000);
    expect(at(999).isDue()).toBe(false);
    expect(at(1_000).isDue()).toBe(true);
    expect(settle.take()).toEqual(target(-10_000, false));
    expect(settle.dueAtMs).toBeNull();
    expect(settle.target).toBeNull();
  });

  it("aTapSettlesFlipSettleAfterItsPress", () => {
    at(0).key(false, 0);
    settle.aim(5, true);
    expect(at(100).released()).toBe(false);
    expect(settle.dueAtMs).toBe(400);
    expect(at(399).isDue()).toBe(false);
    expect(at(400).isDue()).toBe(true);
    expect(settle.take()).toEqual(target(5, true));
  });

  it("aHeldKeyStepsOnTheSharedHeldFlipGrid", () => {
    at(0).key(false, 0);
    const t = DEFAULT_STEP_TIMINGS;
    expect(at(t.flipRepeatDelay - 1).key(true, t.flipRepeatDelay - 1)).toBe(
      false,
    );
    expect(at(t.flipRepeatDelay).key(true, t.flipRepeatDelay)).toBe(true);
    expect(at(t.flipRepeatDelay + 1).key(true, t.flipRepeatDelay + 1)).toBe(
      false,
    );
    const next = t.flipRepeatDelay + t.flipRepeatEvery;
    expect(at(next).key(true, next)).toBe(true);
  });

  it("aRepeatPutsTheFallbackOffEvenWhenItDoesNotStep", () => {
    at(0).key(false, 0);
    expect(at(50).key(true, 50)).toBe(false);
    expect(settle.dueAtMs).toBe(1_050);
  });

  it("aReleaseLongAfterTheLastRepeatSettlesAtOnce", () => {
    at(0).key(false, 0);
    at(900).key(true, 900);
    settle.aim(1, false);
    expect(at(1_400).released()).toBe(true);
    expect(settle.dueAtMs).toBe(1_400);
  });

  it("aStrayReleaseDoesNothing", () => {
    expect(at(0).released()).toBe(false);
    expect(settle.dueAtMs).toBeNull();
  });

  it("repeatsStepAtTheFlipPace", () => {
    expect(at(0).key(false, 0)).toBe(true);
    expect(at(50).key(true, 50)).toBe(false);
    expect(at(400).key(true, 400)).toBe(true);
    expect(at(500).key(true, 500)).toBe(false);
    expect(at(650).key(true, 650)).toBe(true);
  });

  it("aRepeatWithNoKeyTimeStepsOnTheClock", () => {
    at(1_000).key(false, null);
    expect(at(1_400).key(true, null)).toBe(true);
  });

  it("dropGivesBackThePendingTargetAndClearsTheDeadline", () => {
    at(0).key(false, 0);
    settle.aim(7, false);
    expect(settle.drop()).toEqual(target(7, false));
    expect(settle.dueAtMs).toBeNull();
    expect(settle.drop()).toBeNull();
  });
});
