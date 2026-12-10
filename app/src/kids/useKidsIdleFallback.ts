// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { useCallback, useEffect, useMemo } from "react";
import { AppState } from "react-native";
import {
  useKeplerAppStateManager,
  useTVEventHandler,
} from "@amazon-devices/react-native-kepler";
import { KidsIdleFallback, type KidsLock } from "@stationbreak/core";
import { trace } from "../debugTrace";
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
  // The return to the foreground, from Vega's own app-state manager (`useKeplerAppStateManager`: `change` to active, and `focus`), which is what the
  // live screen's media-control and lifecycle code uses. React Native's `AppState` change event was never seen on the stick (0 `app:state` lines after
  // Home and back in a debug build), so it is kept only as a harmless second source. A recheck is idempotent.
  const appState = useKeplerAppStateManager();
  useEffect(() => {
    const subs: { remove(): void }[] = [];
    const add = (source: string, subscribe: () => { remove(): void }) => {
      try {
        subs.push(subscribe());
      } catch {
        // No component instance to listen on: the other source and the timer still work.
        trace("idle:nolisten", source);
      }
    };
    const back = (source: string) => {
      trace("idle:recheck", source);
      fallback.recheck();
    };
    add("change", () =>
      appState.addEventListener("change", (state) => {
        if (state === "active") back("change");
      }),
    );
    add("focus", () => appState.addEventListener("focus", () => back("focus")));
    add("rn", () =>
      AppState.addEventListener("change", (state) => {
        if (state === "active") back("rn");
      }),
    );
    return () =>
      subs.forEach((s) => {
        try {
          s.remove();
        } catch {
          // One that will not go must not keep the others (or the unmount) from going.
        }
      });
  }, [fallback, appState]);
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
