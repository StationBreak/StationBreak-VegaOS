// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { LoadProgress } from "../data";

// What the first-sync screen shows (the Fire app's `FirstSyncPhase`, feature/onboarding firstsync/), apart from React so it is tested
// without a renderer. It is driven by the real load's progress (`LoadProgress`: counts only, never a title, name or id). Fire's `Failed`
// is not a phase here: the screen is given the failure (`FirstSyncScreenProps.failure`), as it is no state of the load's progress.

export type FirstSyncPhase =
  /** The server has been asked and has not sent anything yet. */
  | { readonly kind: "Starting" }
  /** Nothing has come for a while (`WAITING_FOR_NETWORK_MS`), so the TV is probably not on a network. */
  | { readonly kind: "WaitingForNetwork" }
  /** `copied` items are in so far, of `total` once the server has said it (its first page of a library does). */
  | {
      readonly kind: "Syncing";
      readonly copied: number;
      readonly total: number | null;
    }
  /** The library is in and the lineup is being built from it: nothing to count. */
  | { readonly kind: "Building" }
  /** The lineup is built: Stan cheers, then live TV. */
  | { readonly kind: "Done" };

/** How long the first page may take before the count line says it is waiting for the network (Fire's 15 seconds). */
export const WAITING_FOR_NETWORK_MS = 15_000;

/** How long the cheer shows before live TV (Fire: about a second and a half), unless a key skips it. */
export const CHEER_MS = 1_500;

/** What the load's progress means for the screen. `null` is a load that has not reported yet. */
export function phaseOf(progress: LoadProgress | null): FirstSyncPhase {
  if (progress === null || progress.phase === "libraries") {
    return { kind: "Starting" };
  }
  if (progress.phase === "planning") return { kind: "Building" };
  // Items, series, collections: the library is being read. No item yet is still "asking".
  if (progress.items === 0) return { kind: "Starting" };
  return {
    kind: "Syncing",
    copied: progress.items,
    total: progress.itemsTotal,
  };
}

/** How far along the bar is, 0 to 1: never past the end, and empty until the total is known (Fire `Syncing.fraction`). */
export function fractionOf(phase: FirstSyncPhase): number {
  if (phase.kind === "Done") return 1;
  if (phase.kind !== "Syncing" || phase.total === null || phase.total <= 0) {
    return 0;
  }
  return Math.min(1, Math.max(0, phase.copied / phase.total));
}

/** 12345 as "12,345" (Fire formats with the TV's locale; Hermes has no locale data to ask, so the English grouping is written out). */
export const groupDigits = (n: number): string =>
  String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

const programmes = (n: number) => (n === 1 ? "programme" : "programmes");

/** The count line under the bar (Fire `first_sync_*` strings). */
export function countLine(phase: FirstSyncPhase): string {
  switch (phase.kind) {
    case "WaitingForNetwork":
      return "Waiting for your network…";
    case "Syncing":
      return phase.total === null
        ? `${groupDigits(phase.copied)} ${programmes(phase.copied)} so far`
        : `${groupDigits(phase.copied)} of ${groupDigits(phase.total)} ${programmes(phase.total)}`;
    default:
      return "Asking your server for your library…";
  }
}

/** What a screen reader says for the bar. */
export function progressDescription(phase: FirstSyncPhase): string {
  if (phase.kind !== "Syncing" || phase.total === null) {
    return "Getting your library ready";
  }
  return `Getting your library ready: ${groupDigits(phase.copied)} of ${groupDigits(phase.total)} ${programmes(phase.total)}`;
}
