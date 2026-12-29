// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { KeyValueStore } from "../storage/deviceStore";
import { trace } from "../debugTrace";
import { ChoicesStore, choicesKey } from "./choicesStore";
import { encodeChoices, type ViewerChoices } from "./viewerChoices";

// The real AsyncStorage is never touched: every store here is given a fake.
jest.mock("../debugTrace", () => ({ trace: jest.fn() }));
jest.mock(
  "@react-native-async-storage/async-storage",
  () => ({ __esModule: true, default: {} }),
  { virtual: true },
);

const SERVER = "a".repeat(32);
const USER = "b".repeat(32);

const CHOICES: ViewerChoices = [
  {
    id: "starter:example-one",
    state: "userHidden",
    numberOverride: null,
    optInConfirmed: false,
  },
  {
    id: "starter:example-two",
    state: "on",
    numberOverride: 640,
    optInConfirmed: false,
  },
];

class MemoryStore implements KeyValueStore {
  readonly values = new Map<string, string>();
  failGet = false;
  failSet = false;
  failRemove = false;

  getItem(key: string): Promise<string | null> {
    if (this.failGet)
      return Promise.reject(new Error("synthetic read failure"));
    return Promise.resolve(this.values.get(key) ?? null);
  }

  setItem(key: string, value: string): Promise<void> {
    if (this.failSet)
      return Promise.reject(new Error("synthetic write failure"));
    this.values.set(key, value);
    return Promise.resolve();
  }

  removeItem(key: string): Promise<void> {
    if (this.failRemove) {
      return Promise.reject(new Error("synthetic removal failure"));
    }
    this.values.delete(key);
    return Promise.resolve();
  }
}

describe("choicesKey", () => {
  it("is one key per server and user", () => {
    expect(choicesKey(SERVER, USER)).toBe(
      `stationbreak.channels.v1.${SERVER}.${USER}`,
    );
    expect(choicesKey(USER, SERVER)).not.toBe(choicesKey(SERVER, USER));
  });

  it("refuses anything that is not a planner ID", () => {
    for (const bad of [
      "",
      "A".repeat(32),
      "a".repeat(31),
      "a".repeat(33),
      `${"a".repeat(31)}.`,
      `${"a".repeat(32)}\n`,
    ]) {
      expect(choicesKey(bad, USER)).toBeNull();
      expect(choicesKey(SERVER, bad)).toBeNull();
    }
  });
});

describe("ChoicesStore", () => {
  it("reads back what it wrote, for that server and user only", async () => {
    const memory = new MemoryStore();
    const store = new ChoicesStore(memory);
    expect(await store.write(SERVER, USER, CHOICES)).toBe(true);
    expect(await store.read(SERVER, USER)).toEqual(CHOICES);
    expect(await store.read(SERVER, "c".repeat(32))).toEqual([]);
    expect(
      memory.values.get(`stationbreak.channels.v1.${SERVER}.${USER}`),
    ).toBe(encodeChoices(CHOICES));
  });

  it("reads no choices when nothing is stored", async () => {
    expect(
      await new ChoicesStore(new MemoryStore()).read(SERVER, USER),
    ).toEqual([]);
  });

  it("reads no choices from text that does not decode", async () => {
    const memory = new MemoryStore();
    memory.values.set(`stationbreak.channels.v1.${SERVER}.${USER}`, "{");
    expect(await new ChoicesStore(memory).read(SERVER, USER)).toEqual([]);
  });

  // A failed read is not "nothing stored": a save made on it would overwrite a record that is only unreadable (#119).
  it("rejects when the read fails, rather than reading none", async () => {
    const memory = new MemoryStore();
    memory.failGet = true;
    await expect(new ChoicesStore(memory).read(SERVER, USER)).rejects.toThrow();
  });

  it("keeps one key per account: no pair of planner IDs shares a key, and a joined or shifted ID is refused", () => {
    const a = "0".repeat(32);
    const b = "1".repeat(32);
    expect(choicesKey(a, b)).not.toBe(choicesKey(b, a));
    // The separator is not a hex digit and each ID is exactly 32 of them: no ID can borrow from its neighbour.
    expect(choicesKey(`${a}.${"0".repeat(31)}`, b)).toBeNull();
    expect(choicesKey(a.slice(1), `0.${b}`.slice(0, 32))).toBeNull();
  });

  it("says a failed write failed, and keeps what was there", async () => {
    const memory = new MemoryStore();
    const store = new ChoicesStore(memory);
    await store.write(SERVER, USER, CHOICES);
    memory.failSet = true;
    expect(await store.write(SERVER, USER, [])).toBe(false);
    expect(await store.read(SERVER, USER)).toEqual(CHOICES);
  });

  it("refuses to write a list that is not one", async () => {
    const memory = new MemoryStore();
    const twice = [CHOICES[0], CHOICES[0]] as unknown as ViewerChoices;
    expect(await new ChoicesStore(memory).write(SERVER, USER, twice)).toBe(
      false,
    );
    expect(memory.values.size).toBe(0);
  });

  it("forgets the choices, and says when it could not", async () => {
    const memory = new MemoryStore();
    const store = new ChoicesStore(memory);
    await store.write(SERVER, USER, CHOICES);
    expect(await store.forget(SERVER, USER)).toBe(true);
    expect(await store.read(SERVER, USER)).toEqual([]);
    await store.write(SERVER, USER, CHOICES);
    memory.failRemove = true;
    expect(trace).not.toHaveBeenCalled();
    expect(await store.forget(SERVER, USER)).toBe(false);
    expect(trace).toHaveBeenCalledWith("choices:forget", "failed");
    expect(await store.read(SERVER, USER)).toEqual(CHOICES);
  });

  it("stores nothing for an ID that is not a planner ID", async () => {
    const memory = new MemoryStore();
    const store = new ChoicesStore(memory);
    expect(await store.write("not-an-id", USER, CHOICES)).toBe(false);
    expect(await store.forget("not-an-id", USER)).toBe(false);
    expect(await store.read("not-an-id", USER)).toEqual([]);
    expect(memory.values.size).toBe(0);
  });
});
