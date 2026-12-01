import { runtimeMemory, traceWarmMemory } from "./memoryTrace";

// The debug memory lines of the byte warm-up (Level 2): the kept bytes and the number of targets, always; and the runtime's own memory
// figures only when the runtime really exposes them (Hermes `getInstrumentedStats`, `performance.memory`), as whole numbers under fixed words.

type G = {
  HermesInternal?: unknown;
  performance?: { now?: () => number; memory?: unknown };
};
const g = globalThis as unknown as G;
let savedHermes: unknown;
let savedMemory: unknown;

beforeEach(() => {
  savedHermes = g.HermesInternal;
  savedMemory = g.performance?.memory;
});
afterEach(() => {
  g.HermesInternal = savedHermes;
  if (g.performance !== undefined) g.performance.memory = savedMemory;
});

describe("runtimeMemory: what the runtime really exposes, as fixed words and whole numbers", () => {
  it("is nothing when the runtime exposes nothing", () => {
    g.HermesInternal = undefined;
    if (g.performance !== undefined) g.performance.memory = undefined;
    expect(runtimeMemory()).toEqual([]);
  });

  it("reads Hermes's instrumented stats: allocated, heap and malloc bytes", () => {
    g.HermesInternal = {
      getInstrumentedStats: () => ({
        js_allocatedBytes: 1234.7,
        js_heapSize: 5000,
        js_mallocSizeEstimate: 77,
        js_numGCs: 3,
      }),
    };
    expect(runtimeMemory()).toEqual([
      ["jsalloc", 1234],
      ["jsheap", 5000],
      ["jsmalloc", 77],
    ]);
  });

  it("reads performance.memory's used and total JS heap when it is there", () => {
    g.HermesInternal = undefined;
    if (g.performance !== undefined) {
      g.performance.memory = { usedJSHeapSize: 900, totalJSHeapSize: 2000 };
    }
    expect(runtimeMemory()).toEqual([
      ["jsused", 900],
      ["jstotal", 2000],
    ]);
  });

  it("drops anything that is not a finite non-negative number, and never throws", () => {
    g.HermesInternal = {
      getInstrumentedStats: () => ({
        js_allocatedBytes: "12",
        js_heapSize: -1,
        js_mallocSizeEstimate: Number.NaN,
      }),
    };
    expect(runtimeMemory()).toEqual([]);
    g.HermesInternal = {
      getInstrumentedStats: () => {
        throw new Error("synthetic");
      },
    };
    expect(runtimeMemory()).toEqual([]);
  });
});

describe("traceWarmMemory: fixed words and whole numbers", () => {
  it("prints the kept bytes, the number of targets and the runtime's figures", () => {
    g.HermesInternal = {
      getInstrumentedStats: () => ({ js_heapSize: 4096 }),
    };
    const lines: string[] = [];
    const spy = jest.spyOn(console, "log").mockImplementation((l: unknown) => {
      lines.push(String(l));
    });
    try {
      traceWarmMemory("keep", 1000, 2);
    } finally {
      spy.mockRestore();
    }
    expect(lines).toEqual([
      "[sb-debug] warm:mem kind=keep n=1000",
      "[sb-debug] warm:targets kind=keep n=2",
      "[sb-debug] warm:rt kind=jsheap n=4096",
    ]);
  });
});
