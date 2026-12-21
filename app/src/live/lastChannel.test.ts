import type { KeyValueStore } from "../storage/keyValueStore";
import { LastChannelStore, lastChannelKeeper } from "./lastChannel";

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
