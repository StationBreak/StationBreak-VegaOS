// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { createContext } from "react";
import { BackHandler } from "react-native";

// What keeps the screens under Stan's opening from hearing the keys it takes (Fire's `GraphCoverHost` consumes them). Vega's key events and Back
// presses go to every listener, so the screens listen through `useTVEventHandler(unlessOpening(...))` and `addBackListener` here, which say nothing while the opening is
// shown, and for the rest of a key's press that the opening took (its release, and a held key's repeats, are not the screen's either).

/** Whether the opening is drawn over the screen: Welcome's Stan waits it out, to greet as it hands over (Fire `covered`). */
export const OpeningCovers = createContext(false);

let covering = false;
let held = false;
let onBack: () => boolean = () => true;

/** Whether the opening covers the screens, or is still holding a key it took. */
export const isOpeningShown = (): boolean => covering || held;

/** The opening's host says when it covers, and what Back does under it. */
export function setOpeningCover(
  now: boolean,
  back: () => boolean = () => true,
): void {
  covering = now;
  onBack = back;
  if (!now && !held) onBack = () => true;
}

interface RemoteKey {
  readonly eventType: string;
  readonly eventKeyAction?: number;
}

/** The opening's host sees every key: a press while it covers is its to take, until the release (one tick on, so the screens never see the release of it). */
export function openingSawKey(event: RemoteKey): void {
  if (event.eventKeyAction !== 1) {
    if (covering) held = true;
  } else if (held) {
    setTimeout(() => {
      held = false;
    }, 0);
  }
}

/** A screen's key handler for `useTVEventHandler`: it hears no key while the opening is shown. */
export const unlessOpening =
  <E>(handler: (event: E) => void) =>
  (event: E): void => {
    if (!isOpeningShown()) handler(event);
  };

/** A screen's Back: under the opening it is the opening's Back instead, whatever order the listeners were added in. */
export function addBackListener(handler: () => boolean | null | undefined) {
  return BackHandler.addEventListener("hardwareBackPress", () =>
    isOpeningShown() ? onBack() : handler(),
  );
}
