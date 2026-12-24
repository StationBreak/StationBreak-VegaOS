// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Whether a page drawn over the guide asks it to leave its picture label off (#838): the builder's pages opened from
// the guide's About sheet sit beside the picture, where Fire draws no label. A store, since the two are apart in the
// tree: the page is the live screen's slot, the guide its sibling.

import { useEffect, useSyncExternalStore } from "react";

let covering = 0;
const listeners = new Set<() => void>();

function add(by: number): void {
  covering += by;
  listeners.forEach((listener) => listener());
}

/** Leaves the guide's picture label off while the caller is mounted with `active`. */
export function useCoverPictureLabel(active: boolean): void {
  useEffect(() => {
    if (!active) return undefined;
    add(1);
    return () => add(-1);
  }, [active]);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePictureLabelCovered(): boolean {
  return useSyncExternalStore(subscribe, () => covering > 0);
}
