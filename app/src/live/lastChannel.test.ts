import type { KeyValueStore } from "../storage/keyValueStore";
import { dayOf, FULL } from "./liveFixtures";
import {
  decodeSaved,
  encodeSaved,
  LastChannelStore,
  lastChannelKey,
  lastChannelKeeper,
  openChannelFor,
} from "./lastChannel";
import { firstChannel, flipEntries, flipOrder } from "./onAir";

const SERVER = "0123456789abcdef0123456789abcdef";
const USER = "fedcba9876543210fedcba9876543210";

function memory(over: Partial<KeyValueStore> = {}) {
  const data = new Map<string, string>();
  const store: KeyValueStore = {
    getItem: (key) => Promise.resolve(data.get(key) ?? null),
    setItem: (key, value) => {
      data.set(key, value);
      return Promise.resolve();
    },
    removeItem: (key) => {
      data.delete(key);
      return Promise.resolve();
    },
    ...over,
  };
  return { store, data };
}

describe("what is kept: the last channel's id and its number, nothing else (Fire's FileLastChannelStore)", () => {
  it("is one record per server and user, under a key of the two planner ids", () => {
    expect(lastChannelKey(SERVER, USER)).toBe(
      `stationbreak.lastchannel.v1.${SERVER}.${USER}`,
    );
    expect(lastChannelKey("not-an-id", USER)).toBeNull();
    expect(lastChannelKey(SERVER, "")).toBeNull();
  });

  it("writes the id, then on a second line the number; the id alone when there is no number", () => {
    expect(encodeSaved({ id: "ch-12", number: 12 })).toBe("ch-12\n12");
    expect(encodeSaved({ id: "ch-12", number: null })).toBe("ch-12");
  });

  it("reads them back; a blank or implausibly long id, or no text, is no saved channel", () => {
    expect(decodeSaved("ch-12\n12")).toEqual({ id: "ch-12", number: 12 });
    expect(decodeSaved("ch-12")).toEqual({ id: "ch-12", number: null });
    expect(decodeSaved("  ch-12  \n 7 ")).toEqual({ id: "ch-12", number: 7 });
    expect(decodeSaved(null)).toBeNull();
    expect(decodeSaved("")).toBeNull();
    expect(decodeSaved("   \n5")).toBeNull();
    expect(decodeSaved("x".repeat(257))).toBeNull();
    expect(decodeSaved("x".repeat(256))).toEqual({
      id: "x".repeat(256),
      number: null,
    });
  });

  it("a number that is not a whole non-negative number reads as no number, the id still counts", () => {
    for (const text of [
      "ch-1\nabc",
      "ch-1\n-3",
      "ch-1\n1.5",
      "ch-1\n",
      "ch-1\n99999999999999999999",
    ]) {
      expect(decodeSaved(text)).toEqual({ id: "ch-1", number: null });
    }
  });
});

describe("LastChannelStore", () => {
  it("writes under the key, and reads what it wrote", async () => {
    const { store, data } = memory();
    const kept = new LastChannelStore(store);
    expect(await kept.write(SERVER, USER, { id: "ch-7", number: 7 })).toBe(
      true,
    );
    expect([...data.entries()]).toEqual([
      [`stationbreak.lastchannel.v1.${SERVER}.${USER}`, "ch-7\n7"],
    ]);
    expect(await kept.read(SERVER, USER)).toEqual({ id: "ch-7", number: 7 });
  });

  it("another user or server has its own record", async () => {
    const { store } = memory();
    const kept = new LastChannelStore(store);
    await kept.write(SERVER, USER, { id: "ch-7", number: 7 });
    expect(
      await kept.read(SERVER, "00000000000000000000000000000001"),
    ).toBeNull();
    expect(
      await kept.read("00000000000000000000000000000002", USER),
    ).toBeNull();
  });

  it("a read that fails, or a record that is damaged, is no saved channel, never a throw", async () => {
    const failing = new LastChannelStore(
      memory({ getItem: () => Promise.reject(new Error("synthetic")) }).store,
    );
    expect(await failing.read(SERVER, USER)).toBeNull();
    const { store, data } = memory();
    data.set(`stationbreak.lastchannel.v1.${SERVER}.${USER}`, "   \n\n");
    expect(await new LastChannelStore(store).read(SERVER, USER)).toBeNull();
  });

  it("a write that fails answers false, never a throw", async () => {
    const kept = new LastChannelStore(
      memory({ setItem: () => Promise.reject(new Error("synthetic")) }).store,
    );
    expect(await kept.write(SERVER, USER, { id: "ch-7", number: 7 })).toBe(
      false,
    );
  });

  it("stores nothing for ids that are not planner ids, nor an id that cannot be one line", async () => {
    const { store, data } = memory();
    const kept = new LastChannelStore(store);
    expect(await kept.write("nope", USER, { id: "ch-7", number: 7 })).toBe(
      false,
    );
    expect(await kept.write(SERVER, USER, { id: "a\nb", number: 7 })).toBe(
      false,
    );
    expect(await kept.write(SERVER, USER, { id: "a\rb", number: 7 })).toBe(
      false,
    );
    expect(await kept.write(SERVER, USER, { id: "", number: 7 })).toBe(false);
    expect(data.size).toBe(0);
    expect(await kept.read("nope", USER)).toBeNull();
  });
});

describe("where the screen opens (Fire's choose: the saved channel, else its neighbour by number, else the first)", () => {
  const days = [dayOf(2, FULL), dayOf(5, FULL), dayOf(9, FULL)];

  it("is the first channel when nothing was saved", () => {
    expect(openChannelFor(days, null)).toBe(2);
  });

  it("is the saved channel while it is in the lineup", () => {
    expect(openChannelFor(days, { id: "ch-5", number: 5 })).toBe(5);
  });

  it("finds it by id, not by its saved number: a renumbered channel is still the one", () => {
    expect(openChannelFor(days, { id: "ch-9", number: 3 })).toBe(9);
  });

  it("a saved channel that has left lands on the next higher number, by the saved number (#562)", () => {
    expect(openChannelFor(days, { id: "ch-4", number: 4 })).toBe(5);
  });

  it("with none higher, the next lower", () => {
    expect(openChannelFor(days, { id: "ch-12", number: 12 })).toBe(9);
  });

  it("a gone channel the lineup still lists (switched off, hidden) is placed by the number the lineup has, not the saved one", () => {
    const withHidden = [
      dayOf(2, FULL),
      dayOf(7, FULL, "NoMatches"),
      dayOf(9, FULL),
    ];
    expect(openChannelFor(withHidden, { id: "ch-7", number: 1 })).toBe(9);
  });

  it("a gone channel with no saved number lands on the first", () => {
    expect(openChannelFor(days, { id: "ch-4", number: null })).toBe(2);
  });

  it("is null when no channel can be flipped to", () => {
    expect(openChannelFor([dayOf(4, FULL, "NoMatches")], null)).toBeNull();
    expect(openChannelFor([], { id: "ch-4", number: 4 })).toBeNull();
  });
});

describe("the keeper writes one at a time, the latest wins (a store write can finish out of order)", () => {
  /** A store whose setItem calls wait until the test lets each one finish. */
  function deferred() {
    const calls: { value: string; finish: () => void; fail: () => void }[] = [];
    const data = new Map<string, string>();
    let running = 0;
    let most = 0;
    const store: KeyValueStore = {
      getItem: (key) => Promise.resolve(data.get(key) ?? null),
      setItem: (key, value) => {
        running += 1;
        most = Math.max(most, running);
        return new Promise<void>((resolve, reject) => {
          calls.push({
            value,
            finish: () => {
              running -= 1;
              data.set(key, value);
              resolve();
            },
            fail: () => {
              running -= 1;
              reject(new Error("synthetic"));
            },
          });
        });
      },
      removeItem: () => Promise.resolve(),
    };
    return { store, calls, data, most: () => most };
  }

  it("never has two writes in flight: a second waits for the first, and the stored value is the latest", async () => {
    const { store, calls, data, most } = deferred();
    const keeper = lastChannelKeeper(new LastChannelStore(store), SERVER, USER);
    const a = keeper.write({ id: "ch-1", number: 1 });
    const b = keeper.write({ id: "ch-2", number: 2 });
    await Promise.resolve();
    expect(calls).toHaveLength(1);
    calls[0].finish();
    await new Promise((resolve) => setImmediate(resolve));
    expect(calls).toHaveLength(2);
    calls[1].finish();
    // Both callers hear the last write's answer.
    expect(await Promise.all([a, b])).toEqual([true, true]);
    expect(most()).toBe(1);
    expect([...data.values()]).toEqual(["ch-2\n2"]);
  });

  it("when the first finishes AFTER a newer one was asked for, the newer is still the last written", async () => {
    const { store, calls, data } = deferred();
    const keeper = lastChannelKeeper(new LastChannelStore(store), SERVER, USER);
    const a = keeper.write({ id: "ch-1", number: 1 });
    await Promise.resolve();
    const b = keeper.write({ id: "ch-2", number: 2 });
    // The store answers the first write only now: the second has not been started yet.
    expect(calls).toHaveLength(1);
    calls[0].finish();
    await new Promise((resolve) => setImmediate(resolve));
    calls[1].finish();
    await Promise.all([a, b]);
    expect([...data.values()]).toEqual(["ch-2\n2"]);
  });

  it("writes in between are dropped: only the latest of several waiting is written", async () => {
    const { store, calls } = deferred();
    const keeper = lastChannelKeeper(new LastChannelStore(store), SERVER, USER);
    const first = keeper.write({ id: "ch-1", number: 1 });
    const second = keeper.write({ id: "ch-2", number: 2 });
    const third = keeper.write({ id: "ch-3", number: 3 });
    await Promise.resolve();
    calls[0].finish();
    await new Promise((resolve) => setImmediate(resolve));
    expect(calls.map((c) => c.value)).toEqual(["ch-1\n1", "ch-3\n3"]);
    calls[1].finish();
    await Promise.all([first, second, third]);
  });

  it("a failed write does not stop a later one: the next channel is written", async () => {
    const { store, calls, data } = deferred();
    const keeper = lastChannelKeeper(new LastChannelStore(store), SERVER, USER);
    const a = keeper.write({ id: "ch-1", number: 1 });
    await Promise.resolve();
    calls[0].fail();
    expect(await a).toBe(false);
    const b = keeper.write({ id: "ch-2", number: 2 });
    await Promise.resolve();
    expect(calls).toHaveLength(2);
    calls[1].finish();
    expect(await b).toBe(true);
    expect([...data.values()]).toEqual(["ch-2\n2"]);
  });

  it("reads through the same store", async () => {
    const { store } = memory();
    const keeper = lastChannelKeeper(new LastChannelStore(store), SERVER, USER);
    expect(await keeper.read()).toBeNull();
    await keeper.write({ id: "ch-4", number: 4 });
    expect(await keeper.read()).toEqual({ id: "ch-4", number: 4 });
  });
});

describe("the opening rule and the flip rule cannot disagree (one list of flippable channels)", () => {
  const days = [
    dayOf(9, FULL),
    dayOf(2, FULL),
    dayOf(5, FULL, "NoMatches"),
    dayOf(null, FULL),
    dayOf(7, FULL),
  ];

  it("flipOrder is the numbers of the flippable entries, and the first one is the first channel", () => {
    expect(flipEntries(days).map((e) => e.number)).toEqual([
      ...flipOrder(days),
    ]);
    expect(flipOrder(days)).toEqual([2, 7, 9]);
    expect(openChannelFor(days, null)).toBe(firstChannel(days));
  });

  it("every flippable channel is where the saved channel opens, and no hidden or numberless one is", () => {
    for (const entry of flipEntries(days)) {
      expect(openChannelFor(days, { id: entry.id, number: null })).toBe(
        entry.number,
      );
    }
    expect(openChannelFor(days, { id: "ch-5", number: 5 })).toBe(7);
  });
});
