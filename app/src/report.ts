import type { EngineRun } from "./runEngine";

// Development only: posts the engine's timings to a server on the desktop. 10.0.2.2 is the Vega Virtual Device's alias
// for the host (see docs/spikes/vega-device-checks.md); it is NOT loopback, and on a real device on a 10.x network it
// would be some other machine, so a debug build on a device sends this to whoever holds that address. Each function
// below returns at once outside `__DEV__`, so a release build sends nothing; the body is synthetic numbers only: no
// names, no identifiers.
const REPORT_URL = "http://10.0.2.2:18741/report";

interface HermesInfo {
  getRuntimeProperties?: () => Record<string, string>;
}

export interface Conditions {
  readonly dev: boolean;
  readonly hermes: Record<string, string> | null;
  readonly clock: string;
}

export function conditions(clock: string): Conditions {
  const hermes = (globalThis as { HermesInternal?: HermesInfo }).HermesInternal;
  return {
    dev: __DEV__,
    hermes: hermes?.getRuntimeProperties?.() ?? null,
    clock,
  };
}

export async function postReport(
  cond: Conditions,
  runs: readonly { label: string; run: EngineRun }[],
): Promise<void> {
  if (!__DEV__) return;
  const body = {
    conditions: cond,
    runs: runs.map(({ label, run }) => ({
      label,
      librarySize: run.librarySize,
      items: run.itemCount,
      finalised: run.finalised,
      channels: run.channels.length,
      playing: run.channels.filter((c) => c.nowPlaying !== null).length,
      timings: run.timings,
    })),
  };
  try {
    await fetch(REPORT_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    // No server listening: nothing to report to.
  }
}

// Development only: which row took focus, so a run with no way to press keys still shows that focus reaches the list.
export async function postFocus(channelNumber: number): Promise<void> {
  if (!__DEV__) return;
  try {
    await fetch(REPORT_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ focused: channelNumber }),
    });
  } catch {
    // No server listening: nothing to report to.
  }
}
