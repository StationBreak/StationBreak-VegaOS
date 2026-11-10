// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  InMemorySecretStore,
  SECRET_STORE_FAILURE,
  secretStoreSuccess,
} from "../secretStore";

describe("InMemorySecretStore", () => {
  test("saves, loads and clears by key", async () => {
    const store = new InMemorySecretStore();

    expect(await store.load("a")).toEqual(secretStoreSuccess(null));
    await store.save("a", "one");
    await store.save("b", "two");
    expect(await store.load("a")).toEqual(secretStoreSuccess("one"));
    await store.clear("a");
    expect(await store.load("a")).toEqual(secretStoreSuccess(null));
    expect(await store.load("b")).toEqual(secretStoreSuccess("two"));
  });

  test("a storage fault is the failure arm, not an exception", async () => {
    const store = new InMemorySecretStore();
    await store.save("a", "one");

    store.failLoad = true;
    expect(await store.load("a")).toEqual(SECRET_STORE_FAILURE);

    store.failLoad = false;
    store.failSave = true;
    expect(await store.save("a", "two")).toEqual(SECRET_STORE_FAILURE);
    expect(await store.load("a")).toEqual(secretStoreSuccess("one"));
  });

  test("records which keys were written", async () => {
    const store = new InMemorySecretStore();
    await store.save("a", "one");
    store.failSave = true;
    await store.save("b", "two");

    expect(store.writtenKeys).toEqual(["a"]);
    expect(new Set(store.snapshot().keys())).toEqual(new Set(["a"]));
  });
});
