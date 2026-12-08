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
 * Its "change" event delivers 'active', 'background', 'inactive' or 'unknown', the same words as before. A screen that opens while the app
 * is already in the background (a load that finished after Home) enters the gate at once, as no change event will say so.
 */
export function watchBackground(
  gate: Pick<BackgroundGate, "enter" | "leave">,
  source: AppStateSource,
): () => void {
  if (source.getCurrentState() === "background") gate.enter();
  const subscription = source.addAppStateListener("change", (state) => {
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
  return () => subscription.remove();
}
