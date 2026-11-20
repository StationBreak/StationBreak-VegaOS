// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { trace } from "../debugTrace";

// THE NATIVE COOKIE JAR (issue #52, docs/known-limitations.md).
//
// On Vega every `fetch` goes through one native cookie jar the app cannot read or switch off. Jellyfin sets no cookies, but
// a reverse proxy in front of it may keep its own login in one, and that is a credential. The only thing the app can do
// is empty the jar when the user signs out, which is also when a change of server happens (a second session is refused
// while one is held). React Native's own `Networking.clearCookies(callback)` does that; Vega's `react-native-kepler`
// ships it and wires it to `NativeNetworkingKepler.clearCookies`. It is not in Amazon's docs, and whether the native
// side really empties the jar is unmeasured: docs/spikes/vega-device-checks.md has the check. Until then this is
// best effort, and a platform that lacks it or never answers must never hold a sign-out up.

/** The part of React Native's `Networking` this app uses. */
export interface ClearsCookies {
  /** Calls back with true when it removed cookies and false when there were none. */
  clearCookies?: (done: (removed: boolean) => void) => void;
}

/** Empties the platform's cookie jar. Never rejects and never takes longer than `COOKIE_CLEAR_DEADLINE_MS`. */
export interface CookieJar {
  clear(): Promise<void>;
}

/** How long a sign-out waits for the platform to answer. */
export const COOKIE_CLEAR_DEADLINE_MS = 5000;

/**
 * A [CookieJar] over React Native's `Networking`. With no `clearCookies` (undefined), a throw or no answer it resolves
 * anyway; the trace says only which of those happened, never the error text.
 */
export function nativeCookieJar(
  networking: ClearsCookies | undefined,
): CookieJar {
  return {
    clear: () =>
      new Promise<void>((resolve) => {
        const clearCookies = networking?.clearCookies;
        if (typeof clearCookies !== "function") {
          trace("cookies", "unavailable");
          resolve();
          return;
        }
        let settled = false;
        const timer = setTimeout(() => {
          settled = true;
          trace("cookies", "deadline");
          resolve();
        }, COOKIE_CLEAR_DEADLINE_MS);
        try {
          clearCookies.call(networking, () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            trace("cookies", "cleared");
            resolve();
          });
        } catch {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          trace("cookies", "thrown");
          resolve();
        }
      }),
  };
}

/** React Native's `Networking`, or undefined when it cannot be loaded. Never throws. */
export function findNetworking(): ClearsCookies | undefined {
  try {
    // A lazy require: the getter loads the native networking module, and nothing here may stop the app at import.
    const networking = (
      require("react-native") as { Networking?: ClearsCookies }
    ).Networking;
    return networking;
  } catch {
    return undefined;
  }
}
