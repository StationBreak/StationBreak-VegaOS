// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  isSecretStoreSuccess,
  SessionRepository,
  type SecretStore,
} from "@stationbreak/core";

// What is kept for a session must not outlive it (Fire `LogoCache`: `retainOnly(null)` whenever no session is held, the start
// included). The repository answers a launch with no session and a launch whose read failed alike ("signed out"), so this
// watches the store itself: `onNone` runs only when it is CONFIRMED that no session is stored, a read that succeeds and finds
// nothing (every launch's restore reads) or a removal that succeeds (sign-out, a session the server refused). A store that
// fails says nothing.

export function tellingNoStoredSession(
  store: SecretStore,
  onNone: () => void,
): SecretStore {
  const told = (key: string, none: boolean): void => {
    if (none && key === SessionRepository.SESSION_KEY) onNone();
  };
  return {
    save: (key, value) => store.save(key, value),
    async load(key) {
      const result = await store.load(key);
      told(key, isSecretStoreSuccess(result) && result.value === null);
      return result;
    },
    async clear(key) {
      const result = await store.clear(key);
      told(key, isSecretStoreSuccess(result));
      return result;
    },
  };
}
