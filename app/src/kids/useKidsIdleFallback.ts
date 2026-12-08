// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { useCallback, useEffect, useMemo } from "react";
import { AppState } from "react-native";
import { useTVEventHandler } from "@amazon-devices/react-native-kepler";
import { KidsIdleFallback, type KidsLock } from "@stationbreak/core";
import { jsLockClock } from "./kidsLockPlatform";

/**
 * The idle fallback of Family Mode (Fire `KidsIdleFallback`, wired in `MainActivity.onUserInteraction` and `StationBreakApp`): with the mode off
 * and a PIN set, two hours without a key turns it on again, no PIN. This feeds it every remote key and each return to the foreground. It reads
 * no key's name: a key only means someone is there, so no PIN typed on the pad can reach anything here. Not checked on a device: whether
 * `useTVEventHandler` is called for every key (a key the player or a focused view takes), and the clocks across sleep.
 */
export function useKidsIdleFallback(lock: KidsLock): void {
  const fallback = useMemo(
    () => new KidsIdleFallback(lock, jsLockClock()),
    [lock],
  );
  useEffect(() => fallback.start(), [fallback]);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") fallback.recheck();
    });
    return () => sub.remove();
  }, [fallback]);
  useTVEventHandler(useCallback(() => fallback.touch(), [fallback]));
}
