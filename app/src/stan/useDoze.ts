// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { useTVEventHandler } from "@amazon-devices/react-native-kepler";
import { useCallback, useEffect, useRef, useState } from "react";
import type { StanCue } from "./stanCues";

/** How long with no key before Stan dozes off (Fire `DOZE_AFTER_MS`). */
export const DOZE_AFTER_MS = 60_000;

/**
 * The cue Stan shows: asleep, with no bubble, after `DOZE_AFTER_MS` with no key, until a key or a new cue (Fire `DozeTimer`
 * and `dozes`). A busy Stan stays up: the first sync runs for minutes with no key. The key still reaches the screen.
 */
export const useDoze = (cue: StanCue | null): StanCue | null => {
  const [dozing, setDozing] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const awake = cue === null || cue.mood === "busy";
  const stop = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  const wake = useCallback(() => {
    stop();
    setDozing(false);
    if (!awake) {
      timer.current = setTimeout(() => setDozing(true), DOZE_AFTER_MS);
    }
  }, [awake, stop]);
  useEffect(() => {
    wake();
    return stop;
  }, [cue?.mood, cue?.line, wake, stop]);
  useTVEventHandler(wake);
  return dozing && !awake ? { mood: "dozing", line: null } : cue;
};
