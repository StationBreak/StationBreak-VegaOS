// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The quiet window that guards a destructive or irreversible answer from a held or repeated key: the sign-out question's "Sign out" (live/signOutAnswer.ts). (The "yes"
// to an unencrypted connection had one too, until it became a dialog with Cancel focused first, as on Fire: setup/CleartextDialog.tsx.)
// A leaf: no React and no Vega imports.

/** How long after the question appears, or after the last key, a press of its irreversible answer is ignored: a double-tap or a held key. */
export const YES_ARM_MS = 750;

/**
 * Milliseconds from `performance.now()` where it exists, else `Date.now()`. What React Native's own setup does (read in
 * `react-native` 0.83, `Libraries/Core/setUpPerformance.js` and `src/private/webapis/performance/internals/Utilities.js`):
 * `performance.now` is the native `NativePerformance.now` when that module exists, else `global.nativePerformanceNow`, else
 * `Date.now`. So having `performance.now` does NOT prove a clock that cannot jump; whether it is one on a Vega stick is not
 * measured (a pending stick check). A difference that comes out negative is never read as "open" (see `yesStillArming`); a
 * FORWARD jump of a wall-clock fallback cannot be detected and is a documented residual.
 */
export function monotonicMs(): number {
  const p = (globalThis as { performance?: { now?: () => number } })
    .performance;
  return typeof p?.now === "function" ? p.now() : Date.now();
}

/**
 * Whether `at` is at least `YES_ARM_MS` after `lastAt`, the last key or the moment the question appeared. A clock that went
 * backwards (a negative difference) is never quiet.
 */
export function isQuiet(lastAt: number, at: number): boolean {
  const quiet = at - lastAt;
  return quiet >= 0 && quiet >= YES_ARM_MS;
}
