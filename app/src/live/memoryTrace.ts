import { trace } from "../debugTrace";

// Debug builds only (`trace` prints nothing in a release build; this returns before reading anything there): memory lines for the byte
// warm-up (Level 2), so a stick run can show what it holds. The kept bytes and the number of prepared targets are the app's own
// accounting and are always there; the runtime's own figures are printed only when the runtime really exposes them. Fixed words and whole
// numbers only (the trace rules): no id, URL or title can pass. No React or Vega imports.

interface InstrumentedStats {
  readonly js_allocatedBytes?: unknown;
  readonly js_heapSize?: unknown;
  readonly js_mallocSizeEstimate?: unknown;
}

// Hermes's `getInstrumentedStats()` fields, by the trace word each is printed under.
const HERMES_FIELDS = [
  ["jsalloc", "js_allocatedBytes"],
  ["jsheap", "js_heapSize"],
  ["jsmalloc", "js_mallocSizeEstimate"],
] as const;

// The (nonstandard) `performance.memory` fields some JS runtimes expose.
const PERFORMANCE_FIELDS = [
  ["jsused", "usedJSHeapSize"],
  ["jstotal", "totalJSHeapSize"],
] as const;

const wholeBytes = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : null;

/**
 * What the runtime really exposes of its own memory, as [trace word, whole bytes]: Hermes's instrumented stats (allocated, heap and malloc
 * bytes) and `performance.memory` (used and total JS heap), each only when present and a finite non-negative number. Never throws.
 * Whether Vega's Hermes build exposes either is what the first stick run shows; nothing is assumed here.
 */
export function runtimeMemory(): Array<[string, number]> {
  const out: Array<[string, number]> = [];
  try {
    const hermes = (
      globalThis as {
        HermesInternal?: { getInstrumentedStats?: () => InstrumentedStats };
      }
    ).HermesInternal;
    const stats = hermes?.getInstrumentedStats?.();
    if (stats !== undefined && stats !== null) {
      for (const [word, field] of HERMES_FIELDS) {
        const bytes = wholeBytes(stats[field]);
        if (bytes !== null) out.push([word, bytes]);
      }
    }
  } catch {
    // The runtime's figures are optional evidence.
  }
  try {
    const memory = (
      globalThis as { performance?: { memory?: Record<string, unknown> } }
    ).performance?.memory;
    if (memory !== undefined && memory !== null) {
      for (const [word, field] of PERFORMANCE_FIELDS) {
        const bytes = wholeBytes(memory[field]);
        if (bytes !== null) out.push([word, bytes]);
      }
    }
  } catch {
    // Same.
  }
  return out;
}

/**
 * The warm-up's memory at a moment (`point`: keep, drop or take): the bytes kept in all, the number of prepared targets, and the runtime's
 * figures. Debug builds only.
 */
export function traceWarmMemory(
  point: "keep" | "drop" | "take",
  keptBytes: number,
  targets: number,
): void {
  if (!__DEV__) return;
  trace("warm:mem", point, keptBytes);
  trace("warm:targets", point, targets);
  for (const [word, bytes] of runtimeMemory()) trace("warm:rt", word, bytes);
}
