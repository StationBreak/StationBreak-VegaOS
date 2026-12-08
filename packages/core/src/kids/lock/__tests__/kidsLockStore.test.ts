// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  EMPTY_RECORD,
  encodeRecord,
  type KidsLockRecord,
} from "../kidsLockRecord";
import {
  ARMED_KEY,
  RECORD_KEY,
  StoreUnavailable,
  keyValueKidsLockStore,
} from "../kidsLockStore";
import type { PinHash } from "../pinHash";
import { FakeKv } from "../../../testing/kidsLockFakes";

// The key-value store (the Fire's DataStoreKidsLockStoreTest, on the app's key-value store instead of a file): the armed marker, the
// order of the writes, and every way a read or a write can fail. MUSTs 1, 2 and 4.

const pin: PinHash = {
  alg: "sha1",
  salt: new Uint8Array(16).fill(1),
  hash: new Uint8Array(20).fill(2),
  iterations: 10_000,
};
const withPin: KidsLockRecord = { ...EMPTY_RECORD, pin };
const setup = (): {
  kv: FakeKv;
  store: ReturnType<typeof keyValueKidsLockStore>;
} => {
  const kv = new FakeKv();
  return { kv, store: keyValueKidsLockStore(kv) };
};
const putPin = (kv: FakeKv, armed = true): void => {
  kv.data.set(RECORD_KEY, encodeRecord(withPin));
  if (armed) kv.data.set(ARMED_KEY, "1");
};

describe("reading", () => {
  it("a lock never used reads as the empty record", async () => {
    expect(await setup().store.read()).toEqual({
      readable: true,
      record: EMPTY_RECORD,
    });
  });
  it("a stored record reads back", async () => {
    const { kv, store } = setup();
    putPin(kv);
    expect(await store.read()).toEqual({ readable: true, record: withPin });
  });
  it("a lost marker with a record present is the normal state", async () => {
    const { kv, store } = setup();
    putPin(kv, false);
    expect((await store.read()).readable).toBe(true);
  });
  it("a marker and no record is unreadable (the record was lost after a PIN was set)", async () => {
    const { kv, store } = setup();
    kv.data.set(ARMED_KEY, "1");
    expect(await store.read()).toEqual({ readable: false });
  });
  it("a record with no PIN beside the marker is unreadable, not no PIN yet", async () => {
    const { kv, store } = setup();
    kv.data.set(RECORD_KEY, encodeRecord(EMPTY_RECORD));
    kv.data.set(ARMED_KEY, "1");
    expect(await store.read()).toEqual({ readable: false });
  });
  it("a record that does not decode is unreadable", async () => {
    const { kv, store } = setup();
    for (const text of [
      "{",
      "",
      "null",
      encodeRecord(withPin).replace("10000", "9999"),
    ]) {
      kv.data.set(RECORD_KEY, text);
      expect(await store.read()).toEqual({ readable: false });
    }
  });
  it("an error on either key, on its own, is unreadable (MUST 1), whatever the other holds", async () => {
    for (const failing of [`get ${RECORD_KEY}`, `get ${ARMED_KEY}`]) {
      for (const stored of [false, true]) {
        const { kv, store } = setup();
        if (stored) putPin(kv);
        kv.failing.add(failing);
        expect(await store.read()).toEqual({ readable: false });
      }
    }
  });
  it("a read error is not read as nothing stored", async () => {
    const { kv, store } = setup();
    kv.failing.add(`get ${RECORD_KEY}`);
    expect((await store.read()).readable).toBe(false);
    expect(kv.data.size).toBe(0);
  });
});

describe("writing", () => {
  it("the marker is written and read back BEFORE the first PIN's record", async () => {
    const { kv, store } = setup();
    await store.update((r) => ({ ...r, pin }));
    const writes = kv.calls.filter((c) => c.startsWith("set "));
    expect(writes).toEqual([`set ${ARMED_KEY}`, `set ${RECORD_KEY}`]);
    const marker = kv.calls.indexOf(`set ${ARMED_KEY}`);
    expect(kv.calls.indexOf(`get ${ARMED_KEY}`, marker)).toBeGreaterThan(
      marker,
    );
    expect(kv.calls.indexOf(`set ${RECORD_KEY}`)).toBeGreaterThan(
      kv.calls.indexOf(`get ${ARMED_KEY}`, marker),
    );
    expect(kv.data.get(ARMED_KEY)).toBe("1");
  });
  it("a later update does not touch the marker", async () => {
    const { kv, store } = setup();
    await store.update((r) => ({ ...r, pin }));
    kv.calls.length = 0;
    await store.update((r) => ({ ...r, enabled: true }));
    expect(
      kv.calls.filter((c) => c.includes(ARMED_KEY) && !c.startsWith("get ")),
    ).toEqual([]);
  });
  it("a marker that does not read back stops the first PIN and takes the marker back", async () => {
    const { kv, store } = setup();
    kv.readsAs.set(ARMED_KEY, null);
    await expect(store.update((r) => ({ ...r, pin }))).rejects.toBeInstanceOf(
      StoreUnavailable,
    );
    expect(kv.data.has(RECORD_KEY)).toBe(false);
    expect(kv.data.has(ARMED_KEY)).toBe(false);
  });
  it("a marker write that fails writes nothing", async () => {
    const { kv, store } = setup();
    kv.failing.add(`set ${ARMED_KEY}`);
    await expect(store.update((r) => ({ ...r, pin }))).rejects.toBeInstanceOf(
      StoreUnavailable,
    );
    expect(kv.data.size).toBe(0);
  });
  it("a record write that fails takes the marker back, so the lock is no PIN yet again", async () => {
    const { kv, store } = setup();
    kv.failing.add(`set ${RECORD_KEY}`);
    await expect(store.update((r) => ({ ...r, pin }))).rejects.toBeInstanceOf(
      StoreUnavailable,
    );
    kv.failing.clear();
    expect(kv.data.size).toBe(0);
    expect(await store.read()).toEqual({
      readable: true,
      record: EMPTY_RECORD,
    });
  });
  it("a record write that fails when the marker cannot be taken back leaves it: unreadable, the safe side", async () => {
    const { kv, store } = setup();
    kv.failing.add(`set ${RECORD_KEY}`);
    kv.failing.add(`remove ${ARMED_KEY}`);
    await expect(store.update((r) => ({ ...r, pin }))).rejects.toBeInstanceOf(
      StoreUnavailable,
    );
    kv.failing.clear();
    expect(await store.read()).toEqual({ readable: false });
  });
  it("an update of a later record that fails changes nothing the lock reads", async () => {
    const { kv, store } = setup();
    putPin(kv);
    kv.failing.add(`set ${RECORD_KEY}`);
    await expect(
      store.update((r) => ({ ...r, enabled: true })),
    ).rejects.toBeInstanceOf(StoreUnavailable);
    kv.failing.clear();
    expect(await store.read()).toEqual({ readable: true, record: withPin });
  });
  it("nothing is written over an unreadable lock", async () => {
    const { kv, store } = setup();
    kv.data.set(ARMED_KEY, "1");
    await expect(store.update((r) => ({ ...r, pin }))).rejects.toBeInstanceOf(
      StoreUnavailable,
    );
    expect(kv.calls.filter((c) => !c.startsWith("get "))).toEqual([]);
  });
  it("a change that makes a record the decoder would refuse is not written", async () => {
    const { kv, store } = setup();
    await expect(
      store.update((r) => ({ ...r, enabled: true })),
    ).rejects.toBeInstanceOf(StoreUnavailable);
    await expect(
      store.update(() => {
        throw new Error("boom");
      }),
    ).rejects.toBeInstanceOf(StoreUnavailable);
    expect(kv.calls.filter((c) => !c.startsWith("get "))).toEqual([]);
  });
});

describe("MUST 2: the store is the only writer, and it never deletes the record", () => {
  it("over a whole life of the lock no call removes the record, and the marker is removed only after a failed first PIN", async () => {
    const { kv, store } = setup();
    await store.update((r) => ({ ...r, pin }));
    await store.update((r) => ({ ...r, enabled: true, failures: 3 }));
    await store.update((r) => ({ ...r, enabled: false, failures: 0 }));
    expect(kv.calls.filter((c) => c.startsWith("remove "))).toEqual([]);
    kv.data.clear();
    kv.failing.add(`set ${RECORD_KEY}`);
    await store.update((r) => ({ ...r, pin })).catch(() => undefined);
    expect(kv.calls.filter((c) => c.startsWith("remove "))).toEqual([
      `remove ${ARMED_KEY}`,
    ]);
  });
  it("the keys are permanent: the marker has no version and neither sits under a prefix of the app's other keys", () => {
    expect(ARMED_KEY).toBe("stationbreak.kidslock.armed");
    expect(RECORD_KEY).toBe("stationbreak.kidslock.v1");
  });
});
