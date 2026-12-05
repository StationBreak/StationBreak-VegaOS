// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { KeyValueStore } from "../storage/deviceStore";

// How much of the screen's edge the app keeps text and pictures out of: the viewer's choice, because TVs differ (the Fire app's
// `ScreenFit`, core/ui ScreenFit.kt at 94c4c413). Safe keeps 5% in from every edge, which no TV crops; Edge keeps only 1.5%, for a TV
// that shows the whole picture. Surfaces may still run to the screen's edge in either. Pure, apart from the store.

export type ScreenFit = "safe" | "edge";

/** The fraction of the width (and of the height) kept clear at each edge (Fire `OVERSCAN_SAFE`, `OVERSCAN_EDGE`). */
export const OVERSCAN: Readonly<Record<ScreenFit, number>> = {
  safe: 0.05,
  edge: 0.015,
};

/** The words for each fit (Fire `guide_fit_safe`, `guide_fit_edge`). */
export const SCREEN_FIT_LABELS: Readonly<Record<ScreenFit, string>> = {
  safe: "Safe",
  edge: "Edge",
};

/** Safe unless the stored value is exactly "edge": a missing or unknown value is the default (Fire `ScreenFit.decode`). */
export function decodeFit(stored: string | null): ScreenFit {
  return stored === "edge" ? "edge" : "safe";
}

/** What a choice row's Select does: the next fit, round again (Fire `Change.Cycle`). */
export function nextFit(fit: ScreenFit): ScreenFit {
  return fit === "safe" ? "edge" : "safe";
}

export interface Insets {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** The margins of a `width` by `height` screen: the fraction of the width at the sides and of the height at top and bottom (Fire `ScreenLayout.safeArea`). */
export function safeInsets(
  width: number,
  height: number,
  fit: ScreenFit,
): Insets {
  const side = Math.round(width * OVERSCAN[fit]);
  const edge = Math.round(height * OVERSCAN[fit]);
  return { left: side, top: edge, right: side, bottom: edge };
}

/** The key the choice is kept under (plain, no secret; pinned in `noStorage.test.ts`). */
export const SCREEN_FIT_KEY = "stationbreak.screenfit.v1";

/** The viewer's fit, kept in the plain key-value store (a preference, no secret, never tied to a session). */
export class ScreenFitSetting {
  constructor(private readonly kv: KeyValueStore) {}

  /** The stored fit; Safe when nothing is stored, it does not read back as Edge, or the store fails. Never throws. */
  async load(): Promise<ScreenFit> {
    try {
      return decodeFit(await this.kv.getItem(SCREEN_FIT_KEY));
    } catch {
      return "safe";
    }
  }

  /** Stores the fit; false when it could not be (the choice then applies to this run only). Never throws. */
  async save(fit: ScreenFit): Promise<boolean> {
    try {
      await this.kv.setItem(SCREEN_FIT_KEY, fit);
      return true;
    } catch {
      return false;
    }
  }
}
