import type { KeyValueStore } from "../storage/keyValueStore";
import { dayOf, FULL } from "./liveFixtures";
import {
  decodeSaved,
  encodeSaved,
  LastChannelStore,
  lastChannelKey,
  openChannelFor,
} from "./lastChannel";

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
