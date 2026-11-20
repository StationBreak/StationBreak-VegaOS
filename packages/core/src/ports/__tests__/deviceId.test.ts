// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  InMemoryDeviceIdStore,
  StoredDeviceIdProvider,
  type DeviceIdStore,
} from "../deviceId";
import type { SecretStoreResult } from "../secretStore";

describe("StoredDeviceIdProvider", () => {
  test("the first call generates and stores it", async () => {
    const store = new InMemoryDeviceIdStore();
    let counter = 0;
    const provider = new StoredDeviceIdProvider(
      store,
      () => `generated-${++counter}`,
    );

    const id = await provider.deviceId();
    expect(id).toBe("generated-1");
    expect(store.peek()).toBe(id);
  });

  test("later calls return the same value, even from another provider", async () => {
    const store = new InMemoryDeviceIdStore();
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

  test("a device ID store is not a secret store: it has no key-based calls", () => {
    const store: DeviceIdStore = new InMemoryDeviceIdStore();
    expect("load" in store).toBe(false);
    expect("save" in store).toBe(false);
    expect("clear" in store).toBe(false);
  });

  test("a failed load generates one in memory and tries to save without crashing", async () => {
    const store = new InMemoryDeviceIdStore();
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
    expect(store.writes).toBe(0);
  });

  test("a failed save alone keeps the ID for the provider and stores nothing", async () => {
    const store = new InMemoryDeviceIdStore();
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
    expect(store.writes).toBe(0);
    expect(store.peek()).toBeNull();
  });

  test("a failed load never overwrites the stored ID", async () => {
    const store = new InMemoryDeviceIdStore();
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
    expect(store.peek()).toBe(stored);
    expect(store.writes).toBe(1);
  });

  test("an unusable stored ID is replaced", async () => {
    const store = new InMemoryDeviceIdStore();
    await store.saveDeviceId("not a header-safe id");
    const id = await new StoredDeviceIdProvider(
      store,
      () => "generated-1",
    ).deviceId();
    expect(id).toBe("generated-1");
    expect(store.peek()).toBe("generated-1");
  });

  test("the default generator is a random UUID, not a hardware identifier", async () => {
    const id = await new StoredDeviceIdProvider(
      new InMemoryDeviceIdStore(),
    ).deviceId();
    const pattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    expect(pattern.test(id)).toBe(true);

    const other = await new StoredDeviceIdProvider(
      new InMemoryDeviceIdStore(),
    ).deviceId();
    expect(id === other).toBe(false);
  });

  test("two simultaneous first calls return one ID and save once", async () => {
    const store = new InMemoryDeviceIdStore();
    let counter = 0;

    const slow: DeviceIdStore = {
      saveDeviceId(id: string): Promise<SecretStoreResult<void>> {
        return store.saveDeviceId(id);
      },
      async loadDeviceId(): Promise<SecretStoreResult<string | null>> {
        const answer = await store.loadDeviceId();
        await new Promise<void>((resolve) => setTimeout(resolve, 50));
        return answer;
      },
    };

    const shared = new StoredDeviceIdProvider(
      slow,
      () => `generated-${++counter}`,
    );
    const ids = await Promise.all([shared.deviceId(), shared.deviceId()]);

    expect(new Set(ids).size).toBe(1);
    expect(store.writes).toBe(1);
    expect(counter).toBe(1);
  });
});
