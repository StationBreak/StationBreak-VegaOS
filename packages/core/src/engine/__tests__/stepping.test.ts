// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  isStepsCancelled,
  MAX_STEPS_BETWEEN_PAUSES,
  runAsync,
  runSync,
  StepsCancelled,
  YIELD_BUDGET_MS,
  type StepObserver,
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

describe("StepsCancelled", () => {
  it("is recognised by class and by name, and has its own prototype", () => {
    const e = new StepsCancelled();
    expect(e).toBeInstanceOf(StepsCancelled);
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe("StepsCancelled");
    expect(isStepsCancelled(e)).toBe(true);
    // A copy made across a realm or a serialiser still reads as cancelled by its name.
    const copy = Object.assign(new Error("x"), { name: "StepsCancelled" });
    expect(isStepsCancelled(copy)).toBe(true);
    expect(isStepsCancelled(new Error("x"))).toBe(false);
    expect(isStepsCancelled("StepsCancelled")).toBe(false);
  });
});

describe("runAsync", () => {
  /** A clock that moves by `by` ms every time it is read. */
  const clock = (by: number) => {
    let t = 0;
    return () => (t += by);
  };
  const noPause = () => Promise.resolve();
  const open = () => ({ closed: false, ran: 0 });

  it("gives the same result as runSync", async () => {
    const sync = runSync(counting(6, open()));
    const paced = await runAsync(counting(6, open()), {
      pause: noPause,
      now: clock(100),
    });
    expect(paced).toBe(sync);
  });

  it("pauses only when the budget has been spent since the last pause", async () => {
    let pauses = 0;
    await runAsync(counting(40, open()), {
      pause: () => {
        pauses += 1;
        return Promise.resolve();
      },
      now: clock(1),
    });
    // The clock moves 1 ms per read, two reads per step: the 8 ms budget is spent every few steps, not at every step.
    expect(pauses).toBeGreaterThan(0);
    expect(pauses).toBeLessThan(40);
    expect(YIELD_BUDGET_MS).toBe(8);
  });

  it("pauses at every step with a zero budget, and not at all while the clock is still and the steps are few", async () => {
    let pauses = 0;
    const pause = () => {
      pauses += 1;
      return Promise.resolve();
    };
    await runAsync(counting(5, open()), { pause, now: () => 0 });
    expect(pauses).toBe(0);
    await runAsync(counting(5, open()), { pause, now: () => 0, budgetMs: 0 });
    expect(pauses).toBe(5);
  });

  it("a frozen clock fails safe: it still pauses after MAX_STEPS_BETWEEN_PAUSES steps", async () => {
    let pauses = 0;
    const total = MAX_STEPS_BETWEEN_PAUSES * 3 + 5;
    await runAsync(counting(total, open()), {
      pause: () => {
        pauses += 1;
        return Promise.resolve();
      },
      now: () => 42,
    });
    expect(pauses).toBe(3);
  });

  it("runs other work between steps: a timer that was waiting fires before the work ends", async () => {
    const order: string[] = [];
    const timer = new Promise<void>((resolve) =>
      setTimeout(() => {
        order.push("timer");
        resolve();
      }, 0),
    );
    const work = runAsync(counting(3, open()), {
      pause: () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
      now: clock(100),
    }).then(() => order.push("done"));
    await Promise.all([timer, work]);
    expect(order).toEqual(["timer", "done"]);
  });

  it("cancelled during a pause: stops with no further step, closes the generator and throws StepsCancelled", async () => {
    const log = open();
    let live = true;
    const done = runAsync(counting(100, log), {
      pause: () => {
        live = false;
        return Promise.resolve();
      },
      now: clock(100),
      isLive: () => live,
    });
    await expect(done).rejects.toBeInstanceOf(StepsCancelled);
    // The first step ran, the first pause cancelled it: nothing after that.
    expect(log.ran).toBe(1);
    expect(log.closed).toBe(true);
  });

  it("cancelled before the first step: no step runs, the generator is closed", async () => {
    const log = open();
    await expect(
      runAsync(counting(10, log), {
        pause: noPause,
        now: clock(100),
        isLive: () => false,
      }),
    ).rejects.toBeInstanceOf(StepsCancelled);
    expect(log.ran).toBe(0);
    // A generator that never started has nothing to clean up, and closing it is harmless.
  });

  it("a pause that rejects closes the generator and rejects with that error", async () => {
    const log = open();
    await expect(
      runAsync(counting(10, log), {
        pause: () => Promise.reject(new Error("pause failed")),
        now: clock(100),
      }),
    ).rejects.toThrow("pause failed");
    expect(log.closed).toBe(true);
    expect(log.ran).toBe(1);
  });

  it("a clock or a liveness check that throws closes the generator too", async () => {
    const a = open();
    await expect(
      runAsync(counting(10, a), {
        pause: noPause,
        now: () => {
          throw new Error("clock failed");
        },
      }),
    ).rejects.toThrow("clock failed");
    const b = open();
    let checks = 0;
    await expect(
      runAsync(counting(10, b), {
        pause: noPause,
        now: clock(100),
        isLive: () => {
          checks += 1;
          if (checks === 3) throw new Error("live failed");
          return true;
        },
      }),
    ).rejects.toThrow("live failed");
    expect(b.closed).toBe(true);
    expect(b.ran).toBe(2);
  });

  it("a generator that throws rejects, and its cleanup has run", async () => {
    const log = { closed: false };
    function* boom(): Steps<number> {
      try {
        yield;
        throw new Error("synthetic");
      } finally {
        log.closed = true;
      }
    }
    await expect(
      runAsync(boom(), { pause: noPause, now: clock(100) }),
    ).rejects.toThrow("synthetic");
    expect(log.closed).toBe(true);
  });

  it("closing the outer generator closes the one it delegates to (yield*)", async () => {
    const log = { inner: false, outer: false };
    function* inner(): Steps<number> {
      try {
        for (;;) yield;
      } finally {
        log.inner = true;
      }
    }
    function* outer(): Steps<number> {
      try {
        return yield* inner();
      } finally {
        log.outer = true;
      }
    }
    let live = true;
    let pauses = 0;
    await expect(
      runAsync(outer(), {
        pause: () => {
          pauses += 1;
          if (pauses === 2) live = false;
          return Promise.resolve();
        },
        now: clock(100),
        isLive: () => live,
      }),
    ).rejects.toBeInstanceOf(StepsCancelled);
    expect(log).toEqual({ inner: true, outer: true });
  });

  it("rejects with what the steps throw", async () => {
    function* boom(): Steps<number> {
      yield;
      throw new Error("synthetic");
    }
    await expect(
      runAsync(boom(), { pause: noPause, now: clock(100) }),
    ).rejects.toThrow("synthetic");
  });
});

describe("the step observer (debug evidence of which step is long)", () => {
  /** A clock the test moves: reading it gives the time, and a step is given the length the test says. */
  function timed(lengths: readonly number[]) {
    let t = 0;
    let next = 0;
    function* work(): Steps<number> {
      for (const length of lengths) {
        t += length;
        next += 1;
        yield `label${next}`;
      }
      t += 5;
      return next;
    }
    return { now: () => t, work };
  }

  function recorder() {
    const steps: [string, number][] = [];
    let ended = 0;
    const observer: StepObserver = {
      step: (label, ms) => steps.push([label, ms]),
      end: () => {
        ended += 1;
      },
    };
    return { steps, ended: () => ended, observe: () => observer };
  }

  it("tells the observer each step's label (the one it yielded) and length, the last step as `end`, and ends it once", async () => {
    const { now, work } = timed([10, 700, 30]);
    const r = recorder();
    await runAsync(work(), {
      pause: () => Promise.resolve(),
      now,
      observe: r.observe,
    });
    expect(r.steps).toEqual([
      ["label1", 10],
      ["label2", 700],
      ["label3", 30],
      ["end", 5],
    ]);
    expect(r.ended()).toBe(1);
  });

  it("a step that yields nothing is `step`", async () => {
    function* plain(): Steps<number> {
      yield;
      return 1;
    }
    const r = recorder();
    let t = 0;
    await runAsync(plain(), {
      pause: () => Promise.resolve(),
      now: () => (t += 1),
      observe: r.observe,
    });
    expect(r.steps[0][0]).toBe("step");
  });

  it("ends the observer when the work is cancelled or throws, too", async () => {
    const cancelled = recorder();
    await expect(
      runAsync(timed([1, 1, 1]).work(), {
        pause: () => Promise.resolve(),
        now: () => 0,
        isLive: () => false,
        observe: cancelled.observe,
      }),
    ).rejects.toBeInstanceOf(StepsCancelled);
    expect(cancelled.ended()).toBe(1);
    function* boom(): Steps<number> {
      yield "x";
      throw new Error("synthetic");
    }
    const thrown = recorder();
    await expect(
      runAsync(boom(), {
        pause: () => Promise.resolve(),
        now: () => 0,
        observe: thrown.observe,
      }),
    ).rejects.toThrow("synthetic");
    expect(thrown.ended()).toBe(1);
  });

  it("is evidence only: an observer that throws changes nothing about the run", async () => {
    const result = await runAsync(timed([1, 2]).work(), {
      pause: () => Promise.resolve(),
      now: () => 0,
      observe: () => ({
        step: () => {
          throw new Error("observer");
        },
        end: () => {
          throw new Error("observer");
        },
      }),
    });
    expect(result).toBe(2);
  });

  it("no observer: the clock is read no more than before (twice a step at most, for the budget)", async () => {
    let reads = 0;
    await runAsync(timed([1, 1, 1]).work(), {
      pause: () => Promise.resolve(),
      now: () => {
        reads += 1;
        return 0;
      },
    });
    expect(reads).toBeLessThanOrEqual(1 + 2 * 3);
  });
});
