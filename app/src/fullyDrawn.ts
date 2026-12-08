// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { useEffect, useRef } from "react";
import { useKeplerAppStateManager } from "@amazon-devices/react-native-kepler";
import { trace } from "./debugTrace";

// THE FULLY DRAWN MARKER (issue #164, G4). Vega measures the time to fully drawn (TTFD: under 8 s from a cold start,
// 1.5 s from a warm one) only from the `fully_drawn` trace the app emits when it is ready to be used, which is what
// `useReportFullyDrawn` from `@amazon-devices/kepler-performance-api` does (it calls the runtime's
// `performance.reportFullyDrawn`). Without it the KPI reads as unavailable. Whether the number is within the limits is
// a stick measurement (docs/spikes/vega-device-checks.md); this file only emits the marker.
//
// The package is loaded on first use, not imported, and a failure to load it or to call it is silent: the marker is
// nothing the app needs, so an OS that lacks the package's pieces (a package's JS threw at import on a stick whose OS
// lacked its native module and stopped the app before its first screen, #120) must lose the marker, not the app.

type ReportHook = () => () => void;

/** The package's hook from what `load` returns, or null when it did not load or has no such function. Never throws. */
export function loadReportFullyDrawn(load: () => unknown): ReportHook | null {
  try {
    const hook = (load() as { useReportFullyDrawn?: unknown } | undefined)
      ?.useReportFullyDrawn;
    return typeof hook === "function" ? (hook as ReportHook) : null;
  } catch {
    return null;
  }
}

// Decided once per process, so the hook below always runs the same hooks in the same order.
const REPORT_HOOK = loadReportFullyDrawn(() =>
  require("@amazon-devices/kepler-performance-api"),
);

const NOTHING = () => undefined;

/**
 * Emits the fully drawn marker: once when the first real screen is ready (`ready`: the restore and the first load have
 * settled and a screen the viewer can use is up), and again each time the app returns from the background or inactive
 * state once it is ready (a warm start). Silent when the platform has no marker.
 */
export function useFullyDrawn(ready: boolean): void {
  // A hook called under a condition that never changes for the life of the process (REPORT_HOOK is fixed at load).
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const platformReport = REPORT_HOOK === null ? NOTHING : REPORT_HOOK();
  const report = useRef(platformReport);
  report.current = platformReport;
  const readyRef = useRef(ready);
  readyRef.current = ready;

  const emit = () => {
    try {
      report.current();
      trace("fullydrawn");
    } catch {
      // The platform has no marker on this OS; nothing else is affected.
    }
  };

  // Cold start: the first time a real screen is ready.
  const reported = useRef(false);
  useEffect(() => {
    if (!ready || reported.current) return;
    reported.current = true;
    emit();
    // `emit` only reads refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  // Warm start: back from the background or inactive, once a screen is ready. Vega's own app-state manager (react-native's `AppState` is
  // deprecated on Vega); called here, in the app's tree, as the live screen calls it.
  const appState = useKeplerAppStateManager();
  // Whether the app has been away since it was last drawn: in a ref, so a resubscribe (the manager object changing) cannot lose it.
  const awayRef = useRef(false);
  useEffect(() => {
    const subscription = appState.addAppStateListener("change", (state) => {
      if (state === "background" || state === "inactive") {
        awayRef.current = true;
      } else if (state === "active") {
        if (awayRef.current && readyRef.current) emit();
        awayRef.current = false;
      }
    });
    return () => subscription.remove();
    // `emit` only reads refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appState]);
}
