// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { IKeplerAppStateManager } from "@amazon-devices/react-native-kepler";
import { trace } from "../debugTrace";
import type { BackgroundGate } from "./backgroundGate";

/** The part of Vega's app-state manager this watches (`useKeplerAppStateManager()`): the current state and a listener. */
export type AppStateSource = Pick<
  IKeplerAppStateManager,
  "getCurrentState" | "addAppStateListener"
>;

/**
 * Feeds the app's background and foreground changes to `gate`; returns the function that stops watching. The source is Vega's own
 * KeplerAppState manager (react-native's `AppState` is deprecated on Vega: https://developer.amazon.com/docs/react-native-vega/0.83/keplerappstate).
 * Its "change" event delivers 'active', 'background', 'inactive' or 'unknown', the same words as before.
 *
 * The gate is also brought in line with the manager's own current state (`getCurrentState()`): at the start (a screen that opens while the app
 * is already in the background enters at once, as no change event will say so; one that opens active leaves a gate that was entered), on every
 * resubscribe (the screen may subscribe again when the manager object changes) and on the "focus" event (a missed "active" is recovered when the
 * app gains focus). `BackgroundGate.enter` and `leave` are idempotent (each does nothing when the gate is already in that state), so
 * reconciling as often as this can never drop a tune or retune twice.
 */
export function watchBackground(
  gate: Pick<BackgroundGate, "enter" | "leave">,
  source: AppStateSource,
): () => void {
  const reconcile = () => {
    const state = source.getCurrentState();
    if (state === "background") gate.enter();
    else if (state === "active") gate.leave();
  };
  reconcile();
  const change = source.addAppStateListener("change", (state) => {
    // Debug builds only: the platform's state word (a fixed set; anything else prints as "other"), to show when Home reaches the app.
    trace(
      "app:state",
      state === "active" || state === "background" || state === "inactive"
        ? state
        : "other",
    );
    if (state === "background") gate.enter();
    else if (state === "active") gate.leave();
  });
  const focus = source.addAppStateListener("focus", () => {
    const state = source.getCurrentState();
    // Debug builds only: the manager's state as read when focus arrives (a fixed word), so a stick run shows whether it is current at that moment.
    trace(
      "app:focus",
      state === "active" || state === "background" || state === "inactive"
        ? state
        : "other",
    );
    reconcile();
  });
  return () => {
    change.remove();
    focus.remove();
  };
}
