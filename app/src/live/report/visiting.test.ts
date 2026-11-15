// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { Rig, key, target } from "./reporterRig";
import { Visiting } from "./visiting";

beforeEach(() => {
  jest.useFakeTimers({ now: 0 });
});

afterEach(() => {
  jest.useRealTimers();
});

/**
 * A 10 min item (marked played at 9 min watched) is played from 0; at 30 s the play fails, `positionMs` is [failedAt]
 * (or unknown), and it plays on from 30 s at once. Returns when "played" was sent, or null.
 */
async function playedAt(failedAt: number | null): Promise<number | null> {
  const rig = new Rig();
  const visiting = new Visiting(rig.reporter);
  rig.reporter.sittingStarted(1);
  visiting.playing(0, () => {
    rig.reporter.visit(1, key("a"), target("a", 10 * 60_000), 0);
  });
  await rig.at(30_000);
  if (failedAt === null) visiting.failedPlay();
  else visiting.failedPlay(failedAt);
  visiting.playing(30_000, () => {
    rig.reporter.visit(1, key("a"), target("a", 10 * 60_000), 30_000);
  });
  await rig.at(700_000);
  const played = rig.calls.find((call) => call.kind === "played");
  return played === undefined ? null : played.atMs;
}

describe("Visiting", () => {
  it("aFailedPlayClosesItsIntervalAtTheExactPosition", async () => {
    // Exact 20 s watched before the failure, so 9 min is reached at 550 s: the tick at 570 s marks it played.
    expect(await playedAt(20_000)).toBe(570_000);
  });

  it("aFailedPlayWithoutAPositionClosesItAtTheDerivedOne", async () => {
    // 30 s watched before the failure, so 9 min is reached at 540 s: the tick at 540 s marks it played.
    expect(await playedAt(null)).toBe(540_000);
  });
});
