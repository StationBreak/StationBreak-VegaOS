// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { useEffect, useMemo, useState } from "react";
import { AppState } from "react-native";
import {
  periodAt,
  type AudienceLevel,
  type HoursSchedule,
  type KeyValuePort,
} from "@stationbreak/core";
import { loadHours } from "./hoursStore";

const MINUTE_MS = 60_000;

/**
 * The hours-of-operation level that applies now (reference `HoursOfOperation.audience`), or null: Pro is off (`entitled` false: nothing is read,
 * nothing ticks), no schedule, or no period covers now. The device's clock is only READ (`now`, `Date.now`), in its own time zone, each minute
 * (at the minute's edge, so a period's start or end is noticed within a minute) and when the app returns to the foreground (a timer does not count
 * the time the TV slept). The schedule is read once when `entitled` turns on.
 */
export function useHoursPeriod(
  entitled: boolean,
  store: () => KeyValuePort,
  now: () => number = Date.now,
): AudienceLevel | null {
  const [schedule, setSchedule] = useState<HoursSchedule>([]);
  const [at, setAt] = useState(now);
  useEffect(() => {
    if (!entitled) return;
    let live = true;
    void loadHours(store()).then((s) => {
      if (live) setSchedule(s);
    });
    return () => {
      live = false;
    };
    // `store` and `now` are the caller's constants.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entitled]);
  useEffect(() => {
    if (!entitled) return;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const t = now();
      setAt(t);
      timer = setTimeout(tick, MINUTE_MS - (t % MINUTE_MS));
    };
    tick();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") setAt(now());
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entitled]);
  return useMemo(
    () => periodAt(schedule, at, entitled),
    [schedule, at, entitled],
  );
}
