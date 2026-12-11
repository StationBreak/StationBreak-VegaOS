// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { useEffect, useMemo, useState } from "react";
import { useKeplerAppStateManager } from "@amazon-devices/react-native-kepler";
import {
  effectiveLock,
  kidsLockStateOf,
  periodAt,
  type AudienceLevel,
  type HoursSchedule,
  type KeyValuePort,
  type KidsLockState,
  type KidsLockStatus,
} from "@stationbreak/core";
import { trace } from "../debugTrace";
import { loadHours } from "./hoursStore";

const MINUTE_MS = 60_000;

/**
 * The hours-of-operation level that applies now (reference `HoursOfOperation.audience`), or null: Pro is off (`entitled` false: nothing is read,
 * nothing ticks), no schedule, or no period covers now. The device's clock is only READ (`now`, `Date.now`), in its own time zone, each minute
 * (at the minute's edge, so a period's start or end is noticed within a minute) and when the app returns to the foreground (a timer does not count
 * the time the TV slept). The schedule is read once when `entitled` turns on: the editor's port must read it again after saving.
 * `read` is false while `entitled` and the schedule has not been read yet (the lock must not be taken at its raw level meanwhile); it is true
 * at once with Pro off. The time zone is the runtime's: Hermes may cache it at startup, so a zone changed while the app runs may not show until it restarts.
 */
export function useHoursPeriod(
  entitled: boolean,
  store: () => KeyValuePort,
  now: () => number = Date.now,
): { readonly period: AudienceLevel | null; readonly read: boolean } {
  const [schedule, setSchedule] = useState<HoursSchedule | null>(null);
  const [at, setAt] = useState(now);
  // The return to the foreground comes from Vega's own app-state manager; React Native's `AppState` is deprecated on Vega
  // (https://developer.amazon.com/docs/react-native-vega/0.83/keplerappstate) and never reached JS on the stick (noRnAppState.test.ts).
  const appState = useKeplerAppStateManager();
  useEffect(() => {
    if (!entitled) {
      setSchedule(null);
      return;
    }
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
      // A clock that is not a number: look again in a minute.
      timer = setTimeout(
        tick,
        Number.isFinite(t) ? MINUTE_MS - (t % MINUTE_MS) : MINUTE_MS,
      );
    };
    tick();
    return () => clearTimeout(timer);
    // `now` is the caller's constant.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entitled]);
  // Its own effect: a new manager object (resubscribe) must never run `tick`, which sets state.
  useEffect(() => {
    if (!entitled) return;
    const subs: { remove(): void }[] = [];
    const watch = (event: "change" | "focus") => {
      try {
        subs.push(
          appState.addEventListener(event, (state) => {
            if (event === "focus" || state === "active") setAt(now());
          }),
        );
      } catch {
        // No component instance to listen on: the minute timer still runs.
        trace("hours:nolisten", event);
      }
    };
    watch("change");
    watch("focus");
    return () => {
      for (const s of subs) {
        try {
          s.remove();
        } catch {
          // One that will not go must not keep the others from going.
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entitled, appState]);
  const period = useMemo(
    () => periodAt(schedule ?? [], at, entitled),
    [schedule, at, entitled],
  );
  return useMemo(
    () => ({ period, read: !entitled || schedule !== null }),
    [period, entitled, schedule],
  );
}

/**
 * The lock the guide and live TV read: `period` and the real lock, the more restrictive (`effectiveLock`). One object while neither changes, so
 * what depends on it does not run again on every tick. With no period it is the lock's own state. The Settings rows still read the RAW lock
 * (`FamilyView`), not this one, until Pro is ported (reference: the sheet reads the real lock too).
 */
export function useEffectiveLock(
  period: AudienceLevel | null,
  status: KidsLockStatus,
): KidsLockState {
  return useMemo(
    () => effectiveLock(period, kidsLockStateOf(status)),
    [period, status],
  );
}
