// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  ChoicesWriter,
  choicesSettled,
  readForPlan,
  readLimited,
  rememberedByScope,
  rememberedChoices,
  STORE_CALL_LIMIT_MS,
  trackedRecords,
  type ChoicesKeeper,
} from "./choicesWriter";
import type { ViewerChoices } from "./viewerChoices";

// The Channels screen's writes go one at a time, in order. Synthetic choices only.

const ON: ViewerChoices = [
  {
    id: "starter:example-one",
    state: "on",
    numberOverride: null,
    optInConfirmed: true,
  },
];
const HIDDEN: ViewerChoices = [
  {
    id: "starter:example-one",
    state: "userHidden",
    numberOverride: null,
    optInConfirmed: false,
  },
];

/** A reset's plan, already made, with nothing to keep. */
const PLANNED = Promise.resolve(() => undefined);

/** A keeper whose first write is slow: done in the order the calls finish, not the order they were made. */
function slowFirstKeeper() {
  const stored: string[] = [];
  const started: string[] = [];
  let calls = 0;
  const keeper: ChoicesKeeper = {
    read: () => Promise.resolve([]),
    write: (choices) => {
      const label = choices[0]?.state ?? "none";
      started.push(label);
      const delay = calls++ === 0 ? 50 : 0;
      return new Promise((resolve) =>
        setTimeout(() => {
          stored.push(label);
          resolve(true);
        }, delay),
      );
    },
    forget: () => {
      started.push("forget");
      stored.push("forget");
      return Promise.resolve(true);
    },
  };
  return { keeper, stored, started };
}

describe("ChoicesWriter", () => {
  it("stores the last change last even when the first write is slow", async () => {
    const { keeper, stored, started } = slowFirstKeeper();
    const writer = new ChoicesWriter(keeper, true, () => undefined);
    writer.save(ON);
    writer.save(HIDDEN);
    await writer.settled();
    expect(stored).toEqual(["on", "userHidden"]);
    expect(started).toEqual(["on", "userHidden"]);
  });

  it("starts a write only after the one before it has finished", async () => {
    const { keeper, started } = slowFirstKeeper();
    const writer = new ChoicesWriter(keeper, true, () => undefined);
    writer.save(ON);
    writer.save(HIDDEN);
    await Promise.resolve();
    await Promise.resolve();
    expect(started).toEqual(["on"]);
    await writer.settled();
    expect(started).toEqual(["on", "userHidden"]);
  });

  it("keeps a reset in order behind a write", async () => {
    const { keeper, stored } = slowFirstKeeper();
    const writer = new ChoicesWriter(keeper, true, () => undefined);
    writer.save(ON);
    writer.reset(PLANNED);
    await writer.settled();
    expect(stored).toEqual(["on", "forget"]);
  });

  it("says so when a write fails or throws, and goes on with the next", async () => {
    let failures = 0;
    const answers: (boolean | Error)[] = [false, new Error("x"), true];
    const keeper: ChoicesKeeper = {
      read: () => Promise.resolve([]),
      write: () => {
        const next = answers.shift();
        return next instanceof Error
          ? Promise.reject(next)
          : Promise.resolve(next ?? true);
      },
      forget: () => Promise.resolve(true),
    };
    const writer = new ChoicesWriter(keeper, true, () => failures++);
    writer.save(ON);
    writer.save(ON);
    writer.save(ON);
    await writer.settled();
    expect(failures).toBe(2);
  });

  it("a writer made after another waits for its last change", async () => {
    const { keeper, stored, started } = slowFirstKeeper();
    const first = new ChoicesWriter(keeper, true, () => undefined);
    first.save(ON);
    const second = new ChoicesWriter(keeper, true, () => undefined);
    second.save(HIDDEN);
    await Promise.resolve();
    await Promise.resolve();
    expect(started).toEqual(["on"]);
    await second.settled();
    expect(stored).toEqual(["on", "userHidden"]);
    await choicesSettled();
  });

  it("a store call that never returns counts as failed after the limit, and the queue goes on", async () => {
    jest.useFakeTimers();
    try {
      let failures = 0;
      const writes: string[] = [];
      let first = true;
      const keeper: ChoicesKeeper = {
        read: () => Promise.resolve([]),
        write: (choices) => {
          writes.push(choices[0]?.state ?? "none");
          if (first) {
            first = false;
            return new Promise<boolean>(() => undefined);
          }
          return Promise.resolve(true);
        },
        forget: () => Promise.resolve(true),
      };
      const writer = new ChoicesWriter(keeper, true, () => failures++);
      writer.save(ON);
      writer.save(HIDDEN);
      await jest.advanceTimersByTimeAsync(STORE_CALL_LIMIT_MS + 1);
      await writer.settled();
      expect(failures).toBe(1);
      expect(writes).toEqual(["on", "userHidden"]);
    } finally {
      jest.useRealTimers();
    }
  });

  // #119: a call that timed out counts as failed, but the device may still complete it later. A late completion must
  // not leave the store older than the latest change (it could bring back consent the viewer withdrew).
  describe("a stalled call that lands late", () => {
    /** A store that keeps what landed last; the first call stalls until `release` and lands then. */
    function stalledStore(scope?: string) {
      const store = { value: "empty" };
      let release!: () => void;
      let first = true;
      const land = (v: string) => {
        store.value = v;
      };
      const keeper: ChoicesKeeper = {
        scope,
        read: () => Promise.resolve([]),
        write: (choices) => {
          const label = choices[0]?.state ?? "none";
          if (first) {
            first = false;
            return new Promise<boolean>((resolve) => {
              release = () => {
                land(label);
                resolve(true);
              };
            });
          }
          land(label);
          return Promise.resolve(true);
        },
        forget: () => {
          land("forgotten");
          return Promise.resolve(true);
        },
      };
      return { keeper, store, release: () => release() };
    }

    it("is written over again with the latest change, so an older write does not win", async () => {
      jest.useFakeTimers();
      try {
        const { keeper, store, release } = stalledStore();
        let failures = 0;
        const writer = new ChoicesWriter(keeper, true, () => failures++);
        writer.save(ON);
        writer.save(HIDDEN);
        await jest.advanceTimersByTimeAsync(STORE_CALL_LIMIT_MS + 1);
        await writer.settled();
        expect(store.value).toBe("userHidden");
        // The stalled write now lands, over the newer one.
        release();
        await jest.advanceTimersByTimeAsync(0);
        await choicesSettled();
        expect(store.value).toBe("userHidden");
        expect(failures).toBe(1);
      } finally {
        jest.useRealTimers();
      }
    });

    it("a reset that came after it is applied again: withdrawn consent does not come back", async () => {
      jest.useFakeTimers();
      try {
        const { keeper, store, release } = stalledStore();
        const writer = new ChoicesWriter(keeper, true, () => undefined);
        writer.save(ON);
        writer.reset(PLANNED);
        await jest.advanceTimersByTimeAsync(STORE_CALL_LIMIT_MS + 1);
        await writer.settled();
        expect(store.value).toBe("forgotten");
        release();
        await jest.advanceTimersByTimeAsync(0);
        await choicesSettled();
        expect(store.value).toBe("forgotten");
      } finally {
        jest.useRealTimers();
      }
    });

    it("a reset whose plan is rejected forgets nothing, and a stalled write is still repaired", async () => {
      jest.useFakeTimers();
      try {
        const { keeper, store, release } = stalledStore();
        const forgets = jest.spyOn(keeper, "forget");
        const writer = new ChoicesWriter(keeper, true, () => undefined);
        writer.save(ON);
        writer.save(HIDDEN);
        writer.reset(Promise.reject(new Error("synthetic")));
        await jest.advanceTimersByTimeAsync(STORE_CALL_LIMIT_MS + 1);
        await writer.settled();
        release();
        await jest.advanceTimersByTimeAsync(0);
        await choicesSettled();
        expect(store.value).toBe("userHidden");
        expect(forgets).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it("a forget that rejects is a failed reset: a repair does not replay it", async () => {
      jest.useFakeTimers();
      try {
        const { keeper, store, release } = stalledStore();
        const forget = jest.fn(() => Promise.reject(new Error("synthetic")));
        const writer = new ChoicesWriter(
          { ...keeper, forget },
          true,
          () => undefined,
        );
        writer.save(ON);
        const made = writer.reset(PLANNED);
        await jest.advanceTimersByTimeAsync(STORE_CALL_LIMIT_MS + 1);
        await writer.settled();
        expect(await made).toBe(false);
        release();
        await jest.advanceTimersByTimeAsync(0);
        await choicesSettled();
        expect(forget).toHaveBeenCalledTimes(1);
        expect(store.value).toBe("on");
      } finally {
        jest.useRealTimers();
      }
    });

    it("a forget that lands after its time limit never keeps: it could overwrite a newer lineup", async () => {
      jest.useFakeTimers();
      try {
        let forgotten: (ok: boolean) => void = () => undefined;
        const keeper: ChoicesKeeper = {
          read: () => Promise.resolve([]),
          write: () => Promise.resolve(true),
          forget: () =>
            new Promise<boolean>((resolve) => (forgotten = resolve)),
        };
        const keep = jest.fn();
        const writer = new ChoicesWriter(keeper, true, () => undefined);
        const made = writer.reset(Promise.resolve(keep));
        writer.save(ON);
        await jest.advanceTimersByTimeAsync(STORE_CALL_LIMIT_MS + 1);
        await writer.settled();
        forgotten(true);
        await jest.advanceTimersByTimeAsync(0);
        await choicesSettled();
        expect(await made).toBe(false);
        expect(keep).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it("a rejected reset after a failed one forgets nothing, also when a late write is repaired", async () => {
      jest.useFakeTimers();
      try {
        const { keeper, store, release } = stalledStore();
        const forgets = jest
          .spyOn(keeper, "forget")
          .mockResolvedValueOnce(false);
        const writer = new ChoicesWriter(keeper, true, () => undefined);
        writer.save(ON);
        writer.save(HIDDEN);
        writer.reset(PLANNED);
        writer.reset(Promise.reject(new Error("synthetic")));
        await jest.advanceTimersByTimeAsync(STORE_CALL_LIMIT_MS + 1);
        await writer.settled();
        release();
        await jest.advanceTimersByTimeAsync(0);
        await choicesSettled();
        expect(forgets).toHaveBeenCalledTimes(1);
        expect(store.value).toBe("userHidden");
      } finally {
        jest.useRealTimers();
      }
    });

    it("a repair of an accepted reset forgets and keeps again", async () => {
      jest.useFakeTimers();
      try {
        const { keeper, store, release } = stalledStore();
        const keep = jest.fn();
        const writer = new ChoicesWriter(keeper, true, () => undefined);
        writer.save(ON);
        writer.reset(Promise.resolve(keep));
        await jest.advanceTimersByTimeAsync(STORE_CALL_LIMIT_MS + 1);
        await writer.settled();
        expect(keep).toHaveBeenCalledTimes(1);
        release();
        await jest.advanceTimersByTimeAsync(0);
        await choicesSettled();
        expect(store.value).toBe("forgotten");
        expect(keep).toHaveBeenCalledTimes(2);
      } finally {
        jest.useRealTimers();
      }
    });

    it("a keep that throws is a failed reset, and a later change still runs", async () => {
      const { keeper, stored } = slowFirstKeeper();
      let failures = 0;
      const writer = new ChoicesWriter(keeper, true, () => failures++);
      const made = writer.reset(
        Promise.resolve(() => {
          throw new Error("synthetic");
        }),
      );
      writer.save(ON);
      await writer.settled();
      expect(await made).toBe(false);
      expect(failures).toBe(1);
      expect(stored).toEqual(["forget", "on"]);
    });

    it("needs no second write when the stalled call was the latest change", async () => {
      jest.useFakeTimers();
      try {
        const { keeper, store, release } = stalledStore();
        const writes = jest.spyOn(keeper, "write");
        const writer = new ChoicesWriter(keeper, true, () => undefined);
        writer.save(ON);
        await jest.advanceTimersByTimeAsync(STORE_CALL_LIMIT_MS + 1);
        await writer.settled();
        release();
        await jest.advanceTimersByTimeAsync(0);
        await choicesSettled();
        expect(store.value).toBe("on");
        expect(writes).toHaveBeenCalledTimes(1);
      } finally {
        jest.useRealTimers();
      }
    });

    it("is repaired through the latest change of the same account even when a later screen made a new keeper", async () => {
      jest.useFakeTimers();
      try {
        const { keeper, store, release } = stalledStore("account-a");
        const writer = new ChoicesWriter(keeper, true, () => undefined);
        writer.save(ON);
        await jest.advanceTimersByTimeAsync(STORE_CALL_LIMIT_MS + 1);
        // The screen is reopened: another keeper object, the same account, a newer change.
        const again: ChoicesKeeper = {
          scope: "account-a",
          read: () => Promise.resolve([]),
          write: (choices) => {
            store.value = choices[0]?.state ?? "none";
            return Promise.resolve(true);
          },
          forget: () => Promise.resolve(true),
        };
        const next = new ChoicesWriter(again, true, () => undefined);
        next.save(HIDDEN);
        await next.settled();
        release();
        await jest.advanceTimersByTimeAsync(0);
        await choicesSettled();
        expect(store.value).toBe("userHidden");
      } finally {
        jest.useRealTimers();
      }
    });
  });

  // #119, crew:data on #255: the repair of a late settle, its failures, and its limits. Calls are scripted by their order.
  describe("the repair of a late settle", () => {
    type Step = "ok" | "fail" | "stall";
    /** A store whose calls behave as scripted (default "ok"); a stalled call lands what it carries when released. */
    function scripted(script: Step[], scope?: string) {
      const store = { value: "empty" };
      const calls: string[] = [];
      const releases: (() => void)[] = [];
      let n = 0;
      const run = (label: string): Promise<boolean> => {
        calls.push(label);
        const step = script[n++] ?? "ok";
        if (step === "fail") return Promise.resolve(false);
        if (step === "ok") {
          store.value = label;
          return Promise.resolve(true);
        }
        return new Promise<boolean>((resolve) => {
          releases.push(() => {
            store.value = label;
            resolve(true);
          });
        });
      };
      const keeper: ChoicesKeeper = {
        scope,
        read: () => Promise.resolve([]),
        write: (choices) => run(choices[0]?.state ?? "none"),
        forget: () => run("forgotten"),
      };
      return { keeper, store, calls, releases };
    }
    const settle = async (): Promise<void> => {
      await jest.advanceTimersByTimeAsync(0);
      await choicesSettled();
      await jest.advanceTimersByTimeAsync(0);
      await choicesSettled();
    };
    const timeOut = (): Promise<void> =>
      jest.advanceTimersByTimeAsync(STORE_CALL_LIMIT_MS + 1);
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it("a repair that fails warns the viewer: the screen says withdrawn and the store must not say consented in silence", async () => {
      // W1 (consent on) stalls, W2 (withdrawn) is stored, W1 lands late over it, and the repair fails twice.
      const { keeper, store, calls, releases } = scripted([
        "stall",
        "ok",
        "fail",
        "fail",
      ]);
      let failures = 0;
      const writer = new ChoicesWriter(keeper, true, () => failures++);
      writer.save(ON);
      writer.save(HIDDEN);
      await timeOut();
      await writer.settled();
      expect(failures).toBe(1);
      releases[0]();
      await settle();
      expect(calls).toEqual(["on", "userHidden", "userHidden", "userHidden"]);
      expect(store.value).toBe("on");
      // The failed repair (after its one retry) is told, once more.
      expect(failures).toBe(2);
    });

    it("a repair that fails once and then succeeds says nothing more", async () => {
      const { keeper, store, releases } = scripted(["stall", "ok", "fail"]);
      let failures = 0;
      const writer = new ChoicesWriter(keeper, true, () => failures++);
      writer.save(ON);
      writer.save(HIDDEN);
      await timeOut();
      await writer.settled();
      releases[0]();
      await settle();
      expect(store.value).toBe("userHidden");
      expect(failures).toBe(1);
    });

    it("a repair that stalls, and then a third change arrives: the third is what the store ends with", async () => {
      // W1 (on) stalls; W2 (hidden) is stored; W1 lands late, so W2 is repaired and that repair stalls; W3 (on) is handed
      // in meanwhile and stored. The stalled repair then lands W2 over W3, and W3 is repaired in its turn.
      const { keeper, store, calls, releases } = scripted([
        "stall",
        "ok",
        "stall",
        "ok",
      ]);
      const writer = new ChoicesWriter(keeper, true, () => undefined);
      writer.save(ON);
      writer.save(HIDDEN);
      await timeOut();
      await writer.settled();
      releases[0]();
      await jest.advanceTimersByTimeAsync(0);
      writer.save(ON);
      await timeOut();
      await writer.settled();
      expect(calls).toEqual(["on", "userHidden", "userHidden", "on"]);
      expect(store.value).toBe("on");
      releases[1]();
      await settle();
      expect(calls).toEqual(["on", "userHidden", "userHidden", "on", "on"]);
      expect(store.value).toBe("on");
    });

    // crew:data delta on #255: a call that throws at once must not leave the queue rejected.
    it("a write or a forget that throws at once is a failed change, and a later change still runs", async () => {
      const calls: string[] = [];
      const keeper: ChoicesKeeper = {
        read: () => Promise.resolve([]),
        write: (choices) => {
          calls.push(choices[0]?.state ?? "none");
          if (choices[0]?.state === "on") throw new Error("sync");
          return Promise.resolve(true);
        },
        forget: () => {
          calls.push("forget");
          throw new Error("sync");
        },
      };
      let failures = 0;
      const writer = new ChoicesWriter(keeper, true, () => failures++);
      writer.save(ON);
      writer.reset(PLANNED);
      writer.save(HIDDEN);
      await writer.settled();
      await expect(choicesSettled()).resolves.toBeUndefined();
      expect(calls).toEqual(["on", "forget", "userHidden"]);
      expect(failures).toBe(2);
      // And a change handed in later, by another writer, still reaches the store.
      const later = new ChoicesWriter(keeper, true, () => failures++);
      later.save(HIDDEN);
      await later.settled();
      expect(calls).toEqual(["on", "forget", "userHidden", "userHidden"]);
    });

    it("two stalled calls, a second repair that would stall, then a newer change: the store ends on the newer one", async () => {
      // W1 and W2 stall, W3 (hidden) is stored. Each lands late and queues a repair of W3: the first is stored and that
      // forgets the record (asserted below with trackedRecords); the second finds no record and must not run (it would be
      // a fifth call, an extra write of W3). Then W4 (on) is stored and the store ends on it.
      const { keeper, store, calls, releases } = scripted([
        "stall",
        "stall",
        "ok",
        "ok",
        "ok",
        "ok",
      ]);
      const tracked = trackedRecords();
      const writer = new ChoicesWriter(keeper, true, () => undefined);
      writer.save(ON);
      writer.save(ON);
      writer.save(HIDDEN);
      await timeOut();
      await timeOut();
      await writer.settled();
      releases[0]();
      releases[1]();
      await settle();
      expect(calls).toEqual(["on", "on", "userHidden", "userHidden"]);
      expect(trackedRecords()).toBe(tracked);
      writer.save(ON);
      await timeOut();
      await writer.settled();
      await settle();
      expect(calls).toEqual(["on", "on", "userHidden", "userHidden", "on"]);
      expect(store.value).toBe("on");
    });

    it("forgets a record once its latest change is stored and nothing is outstanding, and keeps it while a call is", async () => {
      const base = trackedRecords();
      const done = scripted([]);
      const first = new ChoicesWriter(done.keeper, true, () => undefined);
      first.save(ON);
      await first.settled();
      expect(trackedRecords()).toBe(base);
      const stalled = scripted(["stall", "ok"]);
      const writer = new ChoicesWriter(stalled.keeper, true, () => undefined);
      writer.save(ON);
      writer.save(HIDDEN);
      await timeOut();
      await writer.settled();
      // W2 is stored, but W1 has not settled: the record stays.
      expect(trackedRecords()).toBe(base + 1);
      stalled.releases[0]();
      await settle();
      expect(stalled.store.value).toBe("userHidden");
      // Landing late over nothing newer needs no repair; the record is dropped once a stored change finds none outstanding.
      expect(trackedRecords()).toBeLessThanOrEqual(base + 1);
    });

    it("a stalled forget followed by a write: the write is restored when the forget lands late", async () => {
      const { keeper, store, releases } = scripted(["stall", "ok"]);
      let failures = 0;
      const writer = new ChoicesWriter(keeper, true, () => failures++);
      writer.reset(PLANNED);
      writer.save(HIDDEN);
      await timeOut();
      await writer.settled();
      expect(store.value).toBe("userHidden");
      releases[0]();
      await settle();
      expect(store.value).toBe("userHidden");
      expect(failures).toBe(1);
    });

    it("two stalled calls: the latest change is stored again after each lands, which is redundant and harmless", async () => {
      const { keeper, store, releases } = scripted(["stall", "stall", "ok"]);
      let failures = 0;
      const writer = new ChoicesWriter(keeper, true, () => failures++);
      writer.save(ON);
      writer.save(ON);
      writer.save(HIDDEN);
      await timeOut();
      await timeOut();
      await writer.settled();
      expect(store.value).toBe("userHidden");
      releases[0]();
      await settle();
      releases[1]();
      await settle();
      expect(store.value).toBe("userHidden");
      expect(failures).toBe(2);
    });

    it("two records do not interfere: a stalled call of one account never writes the other's keeper", async () => {
      const a = scripted(["stall"], "account-a");
      const b = scripted([], "account-b");
      const writerA = new ChoicesWriter(a.keeper, true, () => undefined);
      const writerB = new ChoicesWriter(b.keeper, true, () => undefined);
      writerA.save(ON);
      writerB.save(HIDDEN);
      await timeOut();
      await writerB.settled();
      a.releases[0]();
      await settle();
      // A's stalled write was the latest of A, so there is nothing to repair; B was written once and left alone.
      expect(a.calls).toEqual(["on"]);
      expect(a.store.value).toBe("on");
      expect(b.calls).toEqual(["userHidden"]);
      expect(b.store.value).toBe("userHidden");
    });

    it("keepers without a scope are separate records: another keeper's change does not repair this one", async () => {
      const a = scripted(["stall"]);
      const b = scripted([]);
      const writerA = new ChoicesWriter(a.keeper, true, () => undefined);
      writerA.save(ON);
      await timeOut();
      await writerA.settled();
      new ChoicesWriter(b.keeper, true, () => undefined).save(HIDDEN);
      a.releases[0]();
      await settle();
      expect(a.calls).toEqual(["on"]);
      expect(b.calls).toEqual(["userHidden"]);
    });

    it("choicesSettled does not wait for a call that has not settled, and waits for the repair once it is queued", async () => {
      const { keeper, store, releases } = scripted(["stall", "ok"]);
      const writer = new ChoicesWriter(keeper, true, () => undefined);
      writer.save(ON);
      writer.save(HIDDEN);
      await timeOut();
      await writer.settled();
      // The stalled call has not settled: nothing to wait for yet.
      let settled = false;
      choicesSettled()
        .then(() => (settled = true))
        .catch(() => undefined);
      await jest.advanceTimersByTimeAsync(0);
      expect(settled).toBe(true);
      // It settles late; the repair is queued, and what is asked next waits for it.
      releases[0]();
      await jest.advanceTimersByTimeAsync(0);
      await choicesSettled();
      expect(store.value).toBe("userHidden");
    });

    it("an opening read that timed out stores nothing: a save would overwrite a record that is only slow", async () => {
      const { keeper, calls } = scripted([]);
      const slow: ChoicesKeeper = {
        ...keeper,
        read: () => new Promise<ViewerChoices>(() => undefined),
      };
      const read = readLimited(slow);
      await timeOut();
      expect(await read).toBeNull();
      let failures = 0;
      const writer = new ChoicesWriter(keeper, true, () => failures++);
      writer.refuseToStore();
      writer.save(ON);
      writer.reset(PLANNED);
      await writer.settled();
      expect(calls).toEqual([]);
      expect(failures).toBe(2);
    });

    it("the plan's read waits for the changes handed in so far, is limited, and gives none when it hangs", async () => {
      const order: string[] = [];
      const { keeper, releases } = scripted(["stall"]);
      const writer = new ChoicesWriter(keeper, true, () => undefined);
      writer.save(ON);
      const planned = readForPlan(() => {
        order.push("read");
        return Promise.resolve(ON);
      });
      // It has not read: the write ahead of it is still in flight.
      await jest.advanceTimersByTimeAsync(10);
      expect(order).toEqual([]);
      await timeOut();
      expect(await planned).toEqual(ON);
      expect(order).toEqual(["read"]);
      releases[0]();
      await settle();
      const hung = readForPlan(
        () => new Promise<ViewerChoices>(() => undefined),
      );
      await timeOut();
      expect(await hung).toEqual([]);
      const failed = readForPlan(() => Promise.reject(new Error("x")));
      await jest.advanceTimersByTimeAsync(0);
      expect(await failed).toEqual([]);
      const thrown = readForPlan(() => {
        throw new Error("x");
      });
      await jest.advanceTimersByTimeAsync(0);
      expect(await thrown).toEqual([]);
    });
  });

  it("a read that never returns, rejects or throws is null after the limit; an empty one is none", async () => {
    jest.useFakeTimers();
    try {
      const keeper: ChoicesKeeper = {
        read: () => new Promise<ViewerChoices>(() => undefined),
        write: () => Promise.resolve(true),
        forget: () => Promise.resolve(true),
      };
      const done = readLimited(keeper);
      await jest.advanceTimersByTimeAsync(STORE_CALL_LIMIT_MS + 1);
      // Null, not "nothing stored": what is stored is unknown (see refuseToStore).
      expect(await done).toBeNull();
      // A read that returns, or throws, is not changed by the limit.
      const ok: ChoicesKeeper = { ...keeper, read: () => Promise.resolve(ON) };
      expect(await readLimited(ok)).toEqual(ON);
      // A read that fails is not "nothing stored": null, like a timeout, so a save cannot be built on it.
      const bad: ChoicesKeeper = {
        ...keeper,
        read: () => Promise.reject(new Error("x")),
      };
      expect(await readLimited(bad)).toBeNull();
      const thrown: ChoicesKeeper = {
        ...keeper,
        read: () => {
          throw new Error("x");
        },
      };
      expect(await readLimited(thrown)).toBeNull();
      const empty: ChoicesKeeper = {
        ...keeper,
        read: () => Promise.resolve([]),
      };
      expect(await readLimited(empty)).toEqual([]);
    } finally {
      jest.useRealTimers();
    }
  });

  // #121: with no store on the device a change cannot be kept, but it must last as long as the app runs.
  describe("on a device with no store", () => {
    const missing = (scope?: string): ChoicesKeeper => ({
      scope,
      storeMissing: () => true,
      read: () => Promise.reject(new Error("No storage on this device")),
      write: () => Promise.resolve(false),
      forget: () => Promise.resolve(false),
    });

    it("remembers the latest change for the running app, and reads it back first", async () => {
      const keeper = missing("memory-a");
      let failures = 0;
      const writer = new ChoicesWriter(keeper, true, () => failures++);
      expect(rememberedChoices(keeper)).toBeNull();
      writer.save(ON);
      await writer.settled();
      expect(failures).toBe(1);
      expect(rememberedChoices(keeper)).toEqual(ON);
      expect(await readLimited(keeper)).toEqual(ON);
      writer.save(HIDDEN);
      await writer.settled();
      expect(await readLimited(keeper)).toEqual(HIDDEN);
      writer.reset(PLANNED);
      await writer.settled();
      expect(await readLimited(keeper)).toEqual([]);
      expect(rememberedChoices(keeper)).toEqual([]);
      // The plan reads it by the account's scope.
      expect(rememberedByScope("memory-a", () => true)).toEqual([]);
      expect(rememberedByScope("nobody", () => true)).toBeNull();
      // Gated by the same guard a keeper has: with a store present the memory is never read.
      expect(rememberedByScope("memory-a", () => false)).toBeNull();
    });

    it("remembers it for the account, across a reopened screen's new keeper object", async () => {
      new ChoicesWriter(missing("memory-b"), true, () => undefined).save(ON);
      const reopened = missing("memory-b");
      expect(await readLimited(reopened)).toEqual(ON);
      // Another account is not touched.
      expect(rememberedChoices(missing("memory-c"))).toBeNull();
    });

    it("a withdrawal made by a save with consent removed holds when the screen is reopened", async () => {
      const keeper = missing("memory-w");
      const writer = new ChoicesWriter(keeper, true, () => undefined);
      writer.save(ON);
      const withdrawn: ViewerChoices = [{ ...ON[0], optInConfirmed: false }];
      writer.save(withdrawn);
      await writer.settled();
      expect(await readLimited(missing("memory-w"))).toEqual(withdrawn);
    });

    it("a writer that refuses to store still remembers the change, and tells the viewer", async () => {
      const keeper = missing("memory-r");
      let failures = 0;
      const writer = new ChoicesWriter(keeper, true, () => failures++);
      writer.refuseToStore();
      writer.save(ON);
      expect(failures).toBe(1);
      expect(rememberedChoices(keeper)).toEqual(ON);
    });

    it("a keeper with no scope remembers nothing: its key could never be read back", async () => {
      const keeper = missing();
      const writer = new ChoicesWriter(keeper, true, () => undefined);
      writer.save(ON);
      await writer.settled();
      expect(rememberedChoices(keeper)).toBeNull();
      expect(await readLimited(keeper)).toBeNull();
    });

    it("remembers nothing when the device does have a store: the store is the record", async () => {
      const present: ChoicesKeeper = {
        scope: "memory-d",
        storeMissing: () => false,
        read: () => Promise.resolve([]),
        write: () => Promise.resolve(true),
        forget: () => Promise.resolve(true),
      };
      const writer = new ChoicesWriter(present, true, () => undefined);
      writer.save(ON);
      await writer.settled();
      expect(rememberedChoices(present)).toBeNull();
      expect(await readLimited(present)).toEqual([]);
    });

    it("a keeper that cannot say remembers nothing either, and its failed read stays null", async () => {
      const unsure: ChoicesKeeper = {
        scope: "memory-e",
        read: () => Promise.reject(new Error("x")),
        write: () => Promise.resolve(false),
        forget: () => Promise.resolve(false),
      };
      new ChoicesWriter(unsure, true, () => undefined).save(ON);
      expect(rememberedChoices(unsure)).toBeNull();
      expect(await readLimited(unsure)).toBeNull();
    });
  });

  it("with nowhere to store, fails only when the lineup must be stored", () => {
    let failures = 0;
    new ChoicesWriter(null, false, () => failures++).save(ON);
    expect(failures).toBe(0);
    new ChoicesWriter(null, true, () => failures++).save(ON);
    expect(failures).toBe(1);
  });
});
