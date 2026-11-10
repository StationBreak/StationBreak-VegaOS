// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { StoredDeviceIdProvider } from "../deviceId";
import {
  InMemorySecretStore,
  secretStoreSuccess,
  type SecretStore,
  type SecretStoreResult,
} from "../secretStore";

const SESSION_KEY = "session";

describe("StoredDeviceIdProvider", () => {
  test("the first call generates and stores it under its own key", async () => {
    const store = new InMemorySecretStore();
    let counter = 0;
    const provider = new StoredDeviceIdProvider(
      store,
      () => `generated-${++counter}`,
    );

    const id = await provider.deviceId();
    expect(id).toBe("generated-1");
    expect(await store.load(StoredDeviceIdProvider.KEY)).toEqual(
      secretStoreSuccess(id),
    );
    expect(StoredDeviceIdProvider.KEY).not.toBe(SESSION_KEY);
  });

  test("later calls return the same value, even from another provider", async () => {
    const store = new InMemorySecretStore();
    let counter = 0;
    const provider = new StoredDeviceIdProvider(
      store,
      () => `generated-${++counter}`,
    );

    const first = await provider.deviceId();
    expect(await provider.deviceId()).toBe(first);
    expect(
      await new StoredDeviceIdProvider(store, () => "never").deviceId(),
    ).toBe(first);
  });

  test("clearing the session key leaves it", async () => {
    const store = new InMemorySecretStore();
    const provider = new StoredDeviceIdProvider(store, () => "generated-1");

    const id = await provider.deviceId();
    await store.clear(SESSION_KEY);
    expect(
      await new StoredDeviceIdProvider(store, () => "never").deviceId(),
    ).toBe(id);
  });

  test("a failed load generates one in memory and tries to save without crashing", async () => {
    const store = new InMemorySecretStore();
    let counter = 0;
    const provider = new StoredDeviceIdProvider(
      store,
      () => `generated-${++counter}`,
    );
    store.failLoad = true;
    store.failSave = true;

    const id = await provider.deviceId();
    expect(id).toBe("generated-1");
    expect(await provider.deviceId()).toBe(id);
    expect(store.writtenKeys).toEqual([]);
  });

  test("a failed save alone keeps the ID for the provider and stores nothing", async () => {
    const store = new InMemorySecretStore();
    let counter = 0;
    const provider = new StoredDeviceIdProvider(
      store,
      () => `generated-${++counter}`,
    );
    store.failSave = true;

    const id = await provider.deviceId();
    expect(id).toBe("generated-1");
    expect(await provider.deviceId()).toBe(id);
    expect(counter).toBe(1);
    expect(store.writtenKeys).toEqual([]);
    expect(await store.load(StoredDeviceIdProvider.KEY)).toEqual(
      secretStoreSuccess(null),
    );
  });

  test("a failed load never overwrites the stored ID", async () => {
    const store = new InMemorySecretStore();
    let counter = 0;
    const provider = new StoredDeviceIdProvider(
      store,
      () => `generated-${++counter}`,
    );

    const stored = await provider.deviceId();
    store.failLoad = true;
    const other = new StoredDeviceIdProvider(
      store,
      () => "generated-in-memory",
    );
    expect(await other.deviceId()).toBe("generated-in-memory");

    store.failLoad = false;
    expect(await store.load(StoredDeviceIdProvider.KEY)).toEqual(
      secretStoreSuccess(stored),
    );
    expect(store.writtenKeys).toEqual([StoredDeviceIdProvider.KEY]);
  });

  test("the default generator is a random UUID, not a hardware identifier", async () => {
    const id = await new StoredDeviceIdProvider(
      new InMemorySecretStore(),
    ).deviceId();
    const pattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    expect(pattern.test(id)).toBe(true);

    const other = await new StoredDeviceIdProvider(
      new InMemorySecretStore(),
    ).deviceId();
    expect(id === other).toBe(false);
  });

  test("two simultaneous first calls return one ID and save once", async () => {
    const store = new InMemorySecretStore();
    let counter = 0;

    const slow: SecretStore = {
      save(key: string, value: string): Promise<SecretStoreResult<void>> {
        return store.save(key, value);
      },
      async load(key: string): Promise<SecretStoreResult<string | null>> {
        const answer = await store.load(key);
        await new Promise<void>((resolve) => setTimeout(resolve, 50));
        return answer;
      },
      clear(key: string): Promise<SecretStoreResult<void>> {
        return store.clear(key);
      },
    };

    const shared = new StoredDeviceIdProvider(
      slow,
      () => `generated-${++counter}`,
    );
    const ids = await Promise.all([shared.deviceId(), shared.deviceId()]);

    expect(new Set(ids).size).toBe(1);
    expect(store.writtenKeys).toEqual([StoredDeviceIdProvider.KEY]);
    expect(counter).toBe(1);
  });
});
