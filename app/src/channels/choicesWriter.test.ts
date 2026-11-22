// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  ChoicesWriter,
  choicesSettled,
  readLimited,
  STORE_CALL_LIMIT_MS,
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
    writer.reset();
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
        writer.reset();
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

  it("a read that never returns gives no choices after the limit", async () => {
    jest.useFakeTimers();
    try {
      const keeper: ChoicesKeeper = {
        read: () => new Promise<ViewerChoices>(() => undefined),
        write: () => Promise.resolve(true),
        forget: () => Promise.resolve(true),
      };
      const done = readLimited(keeper);
      await jest.advanceTimersByTimeAsync(STORE_CALL_LIMIT_MS + 1);
      expect(await done).toEqual([]);
      // A read that returns, or throws, is not changed by the limit.
      const ok: ChoicesKeeper = { ...keeper, read: () => Promise.resolve(ON) };
      expect(await readLimited(ok)).toEqual(ON);
      const bad: ChoicesKeeper = {
        ...keeper,
        read: () => Promise.reject(new Error("x")),
      };
      expect(await readLimited(bad)).toEqual([]);
    } finally {
      jest.useRealTimers();
    }
  });

  it("with nowhere to store, fails only when the lineup must be stored", () => {
    let failures = 0;
    new ChoicesWriter(null, false, () => failures++).save(ON);
    expect(failures).toBe(0);
    new ChoicesWriter(null, true, () => failures++).save(ON);
    expect(failures).toBe(1);
  });
});
