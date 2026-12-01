// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { AppState } from "react-native";
import { trace } from "../debugTrace";
import type { BackgroundGate } from "./backgroundGate";

/**
 * Feeds the app's background and foreground changes to `gate`; returns the function that stops watching. A screen that
 * opens while the app is already in the background (a load that finished after Home) enters the gate at once, as no
 * change event will say so.
 */
export function watchBackground(
  gate: Pick<BackgroundGate, "enter" | "leave">,
): () => void {
  if (AppState.currentState === "background") gate.enter();
  const subscription = AppState.addEventListener("change", (state) => {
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
