// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { useCallback, useEffect, useMemo } from "react";
import { AppState } from "react-native";
import { useTVEventHandler } from "@amazon-devices/react-native-kepler";
import { KidsIdleFallback, type KidsLock } from "@stationbreak/core";
import { jsLockClock } from "./kidsLockPlatform";

/** Whether `event` is a remote key being pressed down: not a release (eventKeyAction 1), and not a focus or blur. */
export function isKeyPress(event: {
  eventType: string;
  eventKeyAction?: number;
}): boolean {
  return (
    event.eventKeyAction !== 1 &&
    typeof event.eventType === "string" &&
    event.eventType !== "" &&
    event.eventType !== "focus" &&
    event.eventType !== "blur"
  );
}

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
  // A key PRESS counts (not its release, and not a focus or blur event the platform may send when focus moves with nobody there), as in
  // ChannelsScreen. Only the event's type word and action are read, never kept: no PIN typed on the pad can reach anything here.
  useTVEventHandler(
    useCallback(
      (event) => {
        if (isKeyPress(event)) fallback.touch();
      },
      [fallback],
    ),
  );
}
