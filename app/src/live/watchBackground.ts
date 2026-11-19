// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { AppState } from "react-native";

/**
 * Calls `onBackground` when the app goes to the background and `onForeground` when it comes back, each once per
 * change; returns the function that stops watching. Amazon's media-app rule: playback resources are released when the
 * Lifecycle Manager pushes the app to the background (Home, another app, TV off), and the app picks up again on return.
 */
export function watchBackground(
  onBackground: () => void,
  onForeground: () => void,
): () => void {
  let away = false;
  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "background" && !away) {
      away = true;
      onBackground();
    } else if (state === "active" && away) {
      away = false;
      onForeground();
    }
  });
  return () => subscription.remove();
}
