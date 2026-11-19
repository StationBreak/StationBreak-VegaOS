// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { BackgroundGate } from "./backgroundGate";

function fixture() {
  const calls: string[] = [];
  const gate = new BackgroundGate({
    dropTune: () => calls.push("drop"),
    releaseSource: () => calls.push("release"),
    retune: () => calls.push("retune"),
  });
  return { gate, calls };
}

describe("BackgroundGate", () => {
  it("drops the tune and releases the source once on entering, then retunes once on leaving", () => {
    const { gate, calls } = fixture();
    gate.enter();
    gate.enter();
    expect(gate.inBackground).toBe(true);
    gate.leave();
    gate.leave();
    expect(gate.inBackground).toBe(false);
    expect(calls).toEqual(["drop", "release", "retune"]);
  });

  it("does not retune a return it never saw leave", () => {
    const { gate, calls } = fixture();
    gate.leave();
    expect(calls).toEqual([]);
  });

  it("does the whole round again on a later trip", () => {
    const { gate, calls } = fixture();
    for (let trip = 0; trip < 2; trip++) {
      gate.enter();
      gate.leave();
    }
    expect(calls).toEqual([
      "drop",
      "release",
      "retune",
      "drop",
      "release",
      "retune",
    ]);
  });

  it("releases the source when a stale answer lands while away, and only then", () => {
    const { gate, calls } = fixture();
    gate.staleAnswer();
    expect(calls).toEqual([]);
    gate.enter();
    calls.length = 0;
    gate.staleAnswer();
    expect(calls).toEqual(["release"]);
    gate.leave();
    calls.length = 0;
    gate.staleAnswer();
    expect(calls).toEqual([]);
  });

  it("drops before it releases, so the player is stopping when the source is told to stop", () => {
    const { gate, calls } = fixture();
    gate.enter();
    expect(calls.indexOf("drop")).toBeLessThan(calls.indexOf("release"));
  });
});
