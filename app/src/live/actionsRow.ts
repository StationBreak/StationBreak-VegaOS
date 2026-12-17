// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The buttons of the Select banner and where the focus is (Fire v1.0.0 ui/BannerActions.kt `ActionsRow`, ui/LiveKeys.kt
// `movesBetweenButtons`). Fire's row is Live (only while paused or behind), Info, Last (only with a previous channel) and the chips; here
// it is Live and Last: Info and the chips are not built. No React or Vega imports.

export type ActionKey = "live" | "last";

/** The words on the buttons (Fire strings `live_action_live`, `live_action_last`). */
export const ACTION_WORDS: Readonly<Record<ActionKey, string>> = {
  live: "Live",
  last: "Last",
};

/** The buttons shown, left to right: Live while the viewer is paused or behind live, Last when a previous channel exists. */
export function actionsOf(behind: boolean, hasLast: boolean): ActionKey[] {
  return [
    ...(behind ? (["live"] as const) : []),
    ...(hasLast ? (["last"] as const) : []),
  ];
}

/** The button that has the focus: `focus` while it is shown, else the first (Fire: the focus goes to a button that remains when Live goes). */
export function focusedOf(
  items: readonly ActionKey[],
  focus: ActionKey,
): ActionKey | null {
  return items.includes(focus) ? focus : (items[0] ?? null);
}

/** Left or Right moves the focus one button and stops at the ends, as the row's focus search does. */
export function moveFocus(
  items: readonly ActionKey[],
  focus: ActionKey,
  direction: "left" | "right",
): ActionKey | null {
  const at = items.indexOf(focusedOf(items, focus) ?? focus);
  if (at < 0) return null;
  return items[
    Math.min(
      items.length - 1,
      Math.max(0, at + (direction === "right" ? 1 : -1)),
    )
  ];
}

/** The buttons to draw for a banner's row and which has the focus; null for a banner without buttons. */
export function buttonsOf(
  behind: boolean,
  row: { readonly hasLast: boolean; readonly focus: ActionKey } | null,
): { readonly key: ActionKey; readonly focused: boolean }[] | null {
  if (row === null) return null;
  const items = actionsOf(behind, row.hasLast);
  const focus = focusedOf(items, row.focus);
  return items.map((key) => ({ key, focused: key === focus }));
}
