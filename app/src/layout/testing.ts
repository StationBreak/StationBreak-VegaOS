import React from "react";
import { GuideThemeHost } from "./GuideThemeContext";
import { ScreenFitHost } from "./ScreenFitContext";
import { GuideThemeSetting } from "./guideTheme";
import { ScreenFitSetting } from "./screenFit";
import type { KeyValueStore } from "../storage/deviceStore";

// Test helpers for the screens that keep to the safe area (screen fit).

/** The window of the test renderer: React Native's jest default. */
export const TEST_WINDOW = { width: 750, height: 1334 } as const;

/** `node` under a screen fit host whose store holds `stored` (null: nothing stored, so Safe). Draws once the store has been read. */
export function withFit(node: React.ReactNode, stored: string | null) {
  // Only the read is given: these tests look at the margins, and a save then fails quietly (the store is not written to here).
  const kv = { getItem: async () => stored } as unknown as KeyValueStore;
  return React.createElement(ScreenFitHost, {
    setting: new ScreenFitSetting(kv),
    children: node,
  });
}

/** The fit's two cases: nothing stored (Safe, 5%) and Edge (1.5%), with the share each keeps clear. */
export const FIT_CASES = [
  [null, 0.05],
  ["edge", 0.015],
] as const;

/** A style prop (an object or a nest of arrays) as one object. */
export const flatStyle = (style: unknown): Record<string, unknown> =>
  Object.assign({}, ...[style].flat(Infinity).filter(Boolean));

/** What the margins of the test window are at `share` of it: [left or right, top or bottom]. */
export const marginsAt = (share: number) => [
  Math.round(TEST_WINDOW.width * share),
  Math.round(TEST_WINDOW.height * share),
];

/** `node` under an appearance host whose store holds `stored` (null: nothing stored, so Dark). Draws once the store has been read. */
export function withTheme(node: React.ReactNode, stored: string | null) {
  const kv = { getItem: async () => stored } as unknown as KeyValueStore;
  return React.createElement(GuideThemeHost, {
    setting: new GuideThemeSetting(kv),
    children: node,
  });
}
