import type { EngineRun } from "./runEngine";

// Development only: posts the engine's timings to a loopback server on the desktop, which the Vega Virtual Device
// reaches at 10.0.2.2 (see docs/spikes/vega-device-checks.md). Sent only from a debug build (`__DEV__`), never
// from release, and holds synthetic numbers only: no names, no identifiers.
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
