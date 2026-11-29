// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  runAsync,
  runSync,
  StepsCancelled,
  YIELD_BUDGET_MS,
  type Steps,
} from "../stepping";

/** `count` steps, each adding its number; `closed` says whether the generator's cleanup ran. */
function counting(
  count: number,
  log: { closed: boolean; ran: number },
): Steps<number> {
  return (function* (): Steps<number> {
    let sum = 0;
    try {
      for (let i = 1; i <= count; i++) {
        sum += i;
        log.ran = i;
        yield;
      }
      return sum;
    } finally {
      log.closed = true;
    }
  })();
}

describe("runSync", () => {
  it("drives the steps to the end and returns the result", () => {
    const log = { closed: false, ran: 0 };
    expect(runSync(counting(4, log))).toBe(10);
    expect(log.ran).toBe(4);
  });

  it("lets what the steps throw out", () => {
    function* boom(): Steps<number> {
      yield;
      throw new Error("synthetic");
    }
    expect(() => runSync(boom())).toThrow("synthetic");
  });
});

describe("runAsync", () => {
  /** A clock that moves by `by` ms every time it is read. */
  const clock = (by: number) => {
    let t = 0;
    return () => (t += by);
  };

  it("gives the same result as runSync", async () => {
    const a = { closed: false, ran: 0 };
    const b = { closed: false, ran: 0 };
    const sync = runSync(counting(6, a));
    const async = await runAsync(counting(6, b), () => Promise.resolve(), {
      now: clock(100),
    });
    expect(async).toBe(sync);
  });

  it("pauses only when the budget has been spent since the last pause", async () => {
    let pauses = 0;
    const log = { closed: false, ran: 0 };
    // The clock moves 1 ms per read, two reads per step: the 8 ms budget is spent every few steps, not at every step.
    await runAsync(
      counting(40, log),
      () => {
        pauses += 1;
        return Promise.resolve();
      },
      { now: clock(1) },
    );
    expect(pauses).toBeGreaterThan(0);
    expect(pauses).toBeLessThan(40);
    expect(YIELD_BUDGET_MS).toBe(8);
  });

  it("never pauses when the clock does not move, and pauses at every step with a zero budget", async () => {
    let pauses = 0;
    const pause = () => {
      pauses += 1;
      return Promise.resolve();
    };
    await runAsync(counting(5, { closed: false, ran: 0 }), pause, {
      now: () => 0,
    });
    expect(pauses).toBe(0);
    await runAsync(counting(5, { closed: false, ran: 0 }), pause, {
      now: () => 0,
      budgetMs: 0,
    });
    expect(pauses).toBe(5);
  });

  it("runs other work between steps: a timer that was waiting fires before the work ends", async () => {
    const order: string[] = [];
    const timer = new Promise<void>((resolve) =>
      setTimeout(() => {
        order.push("timer");
        resolve();
      }, 0),
    );
    const work = runAsync(
      counting(3, { closed: false, ran: 0 }),
      () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
      { now: clock(100) },
    ).then(() => order.push("done"));
    await Promise.all([timer, work]);
    expect(order).toEqual(["timer", "done"]);
  });

  it("stops after at most one more step when it is no longer live, closes the generator and throws StepsCancelled", async () => {
    const log = { closed: false, ran: 0 };
    let live = true;
    const done = runAsync(
      counting(100, log),
      () => {
        // The caller gives the work up during a pause.
        live = false;
        return Promise.resolve();
      },
      { now: clock(100), isLive: () => live },
    );
    await expect(done).rejects.toBeInstanceOf(StepsCancelled);
    // The first step ran, the first pause cancelled it: no step after that.
    expect(log.ran).toBe(1);
    expect(log.closed).toBe(true);
  });

  it("rejects with what the steps throw", async () => {
    function* boom(): Steps<number> {
      yield;
      throw new Error("synthetic");
    }
    await expect(
      runAsync(boom(), () => Promise.resolve(), { now: clock(100) }),
    ).rejects.toThrow("synthetic");
  });
});
