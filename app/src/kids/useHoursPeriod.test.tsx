// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { act, create } from "react-test-renderer";
import {
  encodeHours,
  type AudienceLevel,
  type KeyValuePort,
  type KidsLockStatus,
} from "@stationbreak/core";
import { HOURS_KEY, loadHours } from "./hoursStore";
import { useEffectiveLock, useHoursPeriod } from "./useHoursPeriod";

// Hours of operation in the app: the schedule read from the store, the device clock read each minute, Pro off meaning nothing is read.

const local = (y: number, mo: number, d: number, h: number, mi: number) =>
  new Date(y, mo - 1, d, h, mi).getTime();
// 2027-01-02 is a Saturday. Saturday 22:00 to Sunday 06:00 is Tots.
const SCHEDULE = encodeHours([
  { day: 6, startMinute: 22 * 60, endMinute: 6 * 60, level: "kids" },
]);

const memory = (text: string | null): KeyValuePort & { reads: number } => {
  const kv = {
    reads: 0,
    getItem: async (key: string) => {
      kv.reads++;
      return key === HOURS_KEY ? text : null;
    },
    setItem: async () => undefined,
    removeItem: async () => undefined,
  };
  return kv;
};

let clock = 0;
const removeWatch = jest.fn();
// Vega's app-state manager: the listener each event name was given.
const mockListeners: Record<string, (data?: unknown) => void> = {};
const makeManager = () => ({
  addEventListener: (name: string, cb: (data?: unknown) => void) => {
    mockListeners[name] = cb;
    return { remove: removeWatch };
  },
});
const mockManager = makeManager();
let mockFreshManager = false;
let mockThrowListen = false;
jest.mock(
  "@amazon-devices/react-native-kepler",
  () => ({
    useKeplerAppStateManager: () => {
      if (mockThrowListen) {
        return {
          addEventListener: () => {
            throw new Error("no instance");
          },
        };
      }
      return mockFreshManager ? makeManager() : mockManager;
    },
  }),
  { virtual: true },
);
function mount(entitled: boolean, kv: KeyValuePort) {
  let seen: AudienceLevel | null = null;
  let readNow = false;
  const Probe = () => {
    const r = useHoursPeriod(
      entitled,
      () => kv,
      () => clock,
    );
    seen = r.period;
    readNow = r.read;
    return null;
  };
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(<Probe />);
  });
  return { seen: () => seen, read: () => readNow, tree };
}
const flush = () => act(async () => undefined);

beforeEach(() => {
  jest.useFakeTimers();
  clock = local(2027, 1, 2, 21, 59);
  removeWatch.mockClear();
  mockFreshManager = false;
  mockThrowListen = false;
  for (const k of Object.keys(mockListeners)) delete mockListeners[k];
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("loadHours", () => {
  it("is no schedule when the record is absent, damaged or unreadable, and never rejects", async () => {
    expect(await loadHours(memory(null))).toEqual([]);
    expect(await loadHours(memory("{"))).toEqual([]);
    const broken: KeyValuePort = {
      getItem: () => Promise.reject(new Error("io")),
      setItem: async () => undefined,
      removeItem: async () => undefined,
    };
    expect(await loadHours(broken)).toEqual([]);
    expect(await loadHours(memory(SCHEDULE))).toHaveLength(1);
  });
});

describe("useHoursPeriod", () => {
  it("follows the device clock across a period's edge, within a minute", async () => {
    const m = mount(true, memory(SCHEDULE));
    await flush();
    expect(m.seen()).toBeNull();
    clock = local(2027, 1, 2, 22, 0);
    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(m.seen()).toBe("kids");
    clock = local(2027, 1, 3, 6, 0);
    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(m.seen()).toBeNull();
  });

  it("with Pro off reads nothing and applies nothing, whatever is stored", async () => {
    const kv = memory(SCHEDULE);
    clock = local(2027, 1, 2, 23, 0);
    const m = mount(false, kv);
    await flush();
    expect(m.seen()).toBeNull();
    expect(kv.reads).toBe(0);
  });

  it("notices a period's edge on returning to the foreground, without waiting for the minute", async () => {
    const m = mount(true, memory(SCHEDULE));
    await flush();
    expect(m.seen()).toBeNull();
    // The TV slept past 22:00: the timer did not count it; the manager's change to active and its focus both bring the time up to date.
    clock = local(2027, 1, 2, 22, 30);
    act(() => mockListeners.change?.("active"));
    expect(m.seen()).toBe("kids");
    clock = local(2027, 1, 3, 7, 0);
    act(() => mockListeners.focus?.());
    expect(m.seen()).toBeNull();
    // Going to the background changes nothing.
    clock = local(2027, 1, 2, 23, 0);
    act(() => mockListeners.change?.("background"));
    expect(m.seen()).toBeNull();
  });

  it("stops its timer and its foreground watch on unmount", async () => {
    const m = mount(true, memory(SCHEDULE));
    await flush();
    const clear = jest.spyOn(globalThis, "clearTimeout");
    act(() => m.tree.unmount());
    expect(clear).toHaveBeenCalled();
    expect(removeWatch).toHaveBeenCalled();
  });

  it("says not read while Pro is on and the schedule is loading, so live TV can wait; with Pro off it is read at once", async () => {
    let release!: (text: string | null) => void;
    const slow: KeyValuePort = {
      getItem: () => new Promise((resolve) => (release = resolve)),
      setItem: async () => undefined,
      removeItem: async () => undefined,
    };
    const m = mount(true, slow);
    expect(m.read()).toBe(false);
    release(SCHEDULE);
    await flush();
    expect(m.read()).toBe(true);
    expect(mount(false, memory(SCHEDULE)).read()).toBe(true);
  });

  it("a clock that is not a number looks again in a minute, and does not throw", async () => {
    clock = Number.NaN;
    const m = mount(true, memory(SCHEDULE));
    await flush();
    expect(m.seen()).toBeNull();
    clock = local(2027, 1, 2, 23, 0);
    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(m.seen()).toBe("kids");
  });
});

describe("useEffectiveLock", () => {
  it("gives one object while neither the period nor the lock changes", () => {
    const status: KidsLockStatus = {
      kind: "known",
      state: { enabled: true, cap: "teen", pinSet: true },
    };
    const seen: unknown[] = [];
    const Probe = ({ period }: { period: AudienceLevel | null }) => {
      seen.push(useEffectiveLock(period, status));
      return null;
    };
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(<Probe period="kids" />);
    });
    act(() => tree.update(<Probe period="kids" />));
    expect(seen[1]).toBe(seen[0]);
    expect(seen[0]).toMatchObject({ enabled: true, cap: "kids" });
    act(() => tree.update(<Probe period="offAir" />));
    expect(seen[2]).not.toBe(seen[0]);
    expect(seen[2]).toMatchObject({ offAir: true });
  });
});

describe("the app-state subscription", () => {
  it("does not loop when the manager is a new object on every render", async () => {
    mockFreshManager = true;
    let renders = 0;
    const Probe = () => {
      renders++;
      useHoursPeriod(
        true,
        () => memory(null),
        () => ++clock, // a different time on every read, so a tick that re-ran would render again
      );
      return null;
    };
    await act(async () => {
      create(<Probe />);
    });
    await flush();
    // The mount, the schedule read and the first tick: a handful, not a loop.
    expect(renders).toBeLessThan(6);
  });

  it("keeps the minute timer when the manager cannot be listened to", async () => {
    mockThrowListen = true;
    const kv = memory(SCHEDULE);
    const m = mount(true, kv);
    await flush();
    expect(m.seen()).toBeNull();
    clock = local(2027, 1, 2, 22, 1);
    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(m.seen()).toBe("kids");
  });
});
