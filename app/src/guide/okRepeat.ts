// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { useCallback, useRef } from "react";
import { monotonicMs } from "../input/quietGate";
import { DIGIT_REPEAT_WINDOW_MS } from "../live/digitEntry";

/**
 * OK acts once per press, never on its repeats (Fire `remoteKeyToAct`): a held one would open a sheet and act on it at
 * once. Call it for every key event; true means a repeat to ignore. Vega's event has no repeat flag, and its OK release
 * is not known to arrive, so a repeat is an OK soon after the last one (as `LiveScreen` tells a held digit's): a lost
 * release leaves no key dead. `heldAtMount`: OK opened this screen and may still be down. The guide tells a held Up, Down
 * or Menu the same way, with an instance for each.
 */
export function useOkRepeat(
  heldAtMount = false,
): (ok: boolean, released: boolean) => boolean {
  // When OK last went down, until its release or another key; undefined until the first render has set it.
  const downAt = useRef<number | null | undefined>(undefined);
  if (downAt.current === undefined) {
    downAt.current = heldAtMount ? monotonicMs() : null;
  }
  return useCallback((ok: boolean, released: boolean) => {
    if (released) {
      if (ok) downAt.current = null;
      return false;
    }
    const last = downAt.current ?? null;
    const at = ok ? monotonicMs() : null;
    downAt.current = at;
    return at !== null && last !== null && at - last <= DIGIT_REPEAT_WINDOW_MS;
  }, []);
}
