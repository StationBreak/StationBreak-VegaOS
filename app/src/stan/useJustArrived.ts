// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { useEffect, useState } from "react";
import { LIBRARIES_CHEER_MS } from "./stanCues";

/**
 * True for `LIBRARIES_CHEER_MS` after `arrived` first turns true (the picker's list first showing), then false for good (Fire
 * `rememberJustArrived`). Before `arrived` it is true: the cheer has not started, and no phase but Choosing reads it.
 */
export function useJustArrived(arrived: boolean): boolean {
  const [cheering, setCheering] = useState(true);
  useEffect(() => {
    if (!arrived) return undefined;
    const timer = setTimeout(() => setCheering(false), LIBRARIES_CHEER_MS);
    return () => clearTimeout(timer);
  }, [arrived]);
  return cheering;
}
