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

  it("drops before it releases, so the player is stopping when the source is told to stop", () => {
    const { gate, calls } = fixture();
    gate.enter();
    expect(calls.indexOf("drop")).toBeLessThan(calls.indexOf("release"));
  });

  describe("a return with work to catch up (#872)", () => {
    function behind() {
      const calls: string[] = [];
      const waits: {
        resolve(): void;
        reject(): void;
        isWanted: () => boolean;
      }[] = [];
      const gate = new BackgroundGate({
        dropTune: () => calls.push("drop"),
        releaseSource: () => calls.push("release"),
        catchUp: (isWanted) =>
          new Promise<void>((resolve, reject) => {
            const fail = () => reject(new Error("given up"));
            waits.push({ resolve, reject: fail, isWanted });
          }),
        retune: () => calls.push("retune"),
      });
      gate.enter();
      gate.leave();
      return { gate, calls, waits };
    }
    const settle = () => new Promise((resolve) => setImmediate(resolve));

    it.each(["resolve", "reject"] as const)(
      "stays away until the work is over, then retunes (%s)",
      async (end) => {
        const { gate, calls, waits } = behind();
        expect(gate.inBackground).toBe(true);
        expect(calls).toEqual(["drop", "release"]);
        waits[0][end]();
        await settle();
        expect(gate.inBackground).toBe(false);
        expect(calls).toEqual(["drop", "release", "retune"]);
      },
    );

    it("starts one catch-up however often the app says it is back", async () => {
      const { gate, calls, waits } = behind();
      gate.leave();
      expect(waits).toHaveLength(1);
      waits[0].resolve();
      await settle();
      expect(calls).toEqual(["drop", "release", "retune"]);
    });

    it("gives the return up when the app leaves again, and the next return retunes once", async () => {
      const { gate, calls, waits } = behind();
      expect(waits[0].isWanted()).toBe(true);
      gate.enter();
      // The first build is told to stop, so two never run over each other.
      expect(waits[0].isWanted()).toBe(false);
      waits[0].resolve();
      await settle();
      expect(gate.inBackground).toBe(true);
      expect(calls).toEqual(["drop", "release"]);
      gate.leave();
      waits[1].resolve();
      await settle();
      expect(calls).toEqual(["drop", "release", "retune"]);
    });
  });
});
