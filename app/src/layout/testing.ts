import React from "react";
import type { ReactTestRenderer } from "react-test-renderer";
import { ChannelChangeSetting } from "./channelChange";
import { GuideThemeSetting } from "./guideTheme";
import { ScreenFitSetting } from "./screenFit";
import { ViewerPreferencesHost } from "./ViewerPreferencesHost";
import type { KeyValueStore } from "../storage/deviceStore";

// Test helpers for the screens that keep to the safe area (screen fit).

/** The window of the test renderer: React Native's jest default. */
export const TEST_WINDOW = { width: 750, height: 1334 } as const;

const NOTHING = { getItem: async () => null } as unknown as KeyValueStore;
const reading = (stored: string | null) =>
  ({ getItem: async () => stored }) as unknown as KeyValueStore;

/**
 * `node` under the preferences host, with each preference read from the given store (default: nothing stored, so Safe, Dark and the stand-by card). Draws once
 * both have been read. Only the reads are given by `withFit` and `withTheme`: these tests look at what is drawn, and a save fails quietly.
 */
export function withPreferences(
  node: React.ReactNode,
  stores: {
    fit?: KeyValueStore;
    theme?: KeyValueStore;
    change?: KeyValueStore;
  } = {},
) {
  return React.createElement(ViewerPreferencesHost, {
    settings: {
      screenFit: new ScreenFitSetting(stores.fit ?? NOTHING),
      guideTheme: new GuideThemeSetting(stores.theme ?? NOTHING),
      channelChange: new ChannelChangeSetting(stores.change ?? NOTHING),
    },
    children: node,
  });
}

/** `node` with the screen fit read as `stored` (null: nothing stored, so Safe). */
export const withFit = (node: React.ReactNode, stored: string | null) =>
  withPreferences(node, { fit: reading(stored) });

/** `node` with the appearance read as `stored` (null: nothing stored, so Dark). */
export const withTheme = (node: React.ReactNode, stored: string | null) =>
  withPreferences(node, { theme: reading(stored) });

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

/** `node` with the channel-change style read as `stored` (null: nothing stored, so the stand-by card). */
export const withChannelChange = (
  node: React.ReactNode,
  stored: string | null,
) => withPreferences(node, { change: reading(stored) });

/** The hint row as a screen reader says it (its one `aria-label`), or null when none is drawn. */
export function hintLine(tree: ReactTestRenderer): string | null {
  const row = tree.root.findAll(
    (n) => typeof n.type === "string" && n.props.testID === "key-hint-row",
  )[0];
  return row === undefined ? null : (row.props["aria-label"] as string);
}
