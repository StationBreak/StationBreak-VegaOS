// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { useEffect, useState } from "react";
import type { KidsLock, KidsLockStatus } from "@stationbreak/core";

/**
 * The Kids Mode lock's status as it is now, reading the stored lock once when it is first used. `unknown` until that read has finished (and
 * for good if it never does): every reader treats unknown as the lock on at the narrowest cap (`kidsLockStateOf`), so a failed or slow
 * read never opens anything. Never throws.
 */
export function useKidsLockStatus(lock: KidsLock): KidsLockStatus {
  const [status, setStatus] = useState<KidsLockStatus>(() => lock.status());
  useEffect(() => {
    const stop = lock.subscribe(setStatus);
    // A change between the first render and now.
    setStatus(lock.status());
    // After the read, the lock's own latest status (a later published change is never overwritten by the older value `load` resolved with).
    lock.load().then(
      () => setStatus(lock.status()),
      () => undefined,
    );
    return stop;
  }, [lock]);
  return status;
}
