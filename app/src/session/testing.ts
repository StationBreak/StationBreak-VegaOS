// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Test helpers for the session wiring. Production wiring is `composition.ts` alone, and `composition.test.ts` checks
// that it uses none of these.

import {
  InMemoryDeviceIdStore,
  InMemorySecretStore,
  SessionRepository,
  StoredDeviceIdProvider,
  type DeviceIdProvider,
  type MediaServer,
} from "@stationbreak/core";

/** A device ID provider that keeps the ID in memory only. */
export function memoryDeviceIds(): DeviceIdProvider {
  return new StoredDeviceIdProvider(new InMemoryDeviceIdStore());
}

/** A session repository over an in-memory store, for tests that do not look at persistence. */
export function inMemoryRepo(
  server: Pick<MediaServer, "resume">,
  store: InMemorySecretStore = new InMemorySecretStore(),
): SessionRepository {
  return new SessionRepository(store, server);
}
