import { runtimeMemory, traceWarmMemory } from "./memoryTrace";

// The debug memory lines of the byte warm-up (Level 2): the kept bytes and the number of targets, always; and the runtime's own memory
// figures only when the runtime really exposes them (Hermes `getInstrumentedStats`, `performance.memory`), as whole numbers under fixed words.

type G = {
  HermesInternal?: unknown;
  performance?: { now?: () => number; memory?: unknown };
};
const g = globalThis as unknown as G;
const hadHermes = "HermesInternal" in globalThis;
const savedHermes: unknown = g.HermesInternal;
const hadMemory = g.performance !== undefined && "memory" in g.performance;
const savedMemory: unknown = g.performance?.memory;

// What was there before (or nothing at all, by deleting the property, not by assigning undefined) is put back.
afterEach(() => {
  if (hadHermes) g.HermesInternal = savedHermes;
  else delete g.HermesInternal;
  if (g.performance !== undefined) {
    if (hadMemory) g.performance.memory = savedMemory;
    else delete g.performance.memory;
  }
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

describe("runtimeMemory: odd runtimes", () => {
  const setHermes = (stats: unknown) => {
    g.HermesInternal = { getInstrumentedStats: () => stats };
  };

  it("a stats call that returns a non-object, null or a string gives nothing", () => {
    for (const odd of [undefined, null, "stats", 42, true]) {
      setHermes(odd);
      expect(runtimeMemory()).toEqual([]);
    }
  });

  it("a getInstrumentedStats that is not a function gives nothing", () => {
    g.HermesInternal = { getInstrumentedStats: 5 };
    expect(runtimeMemory()).toEqual([]);
  });

  it("a throwing getter on HermesInternal or on performance.memory gives nothing and does not throw", () => {
    Object.defineProperty(g, "HermesInternal", {
      configurable: true,
      get() {
        throw new Error("synthetic");
      },
    });
    expect(runtimeMemory()).toEqual([]);
    delete g.HermesInternal;
    if (g.performance !== undefined) {
      Object.defineProperty(g.performance, "memory", {
        configurable: true,
        get() {
          throw new Error("synthetic");
        },
      });
      expect(runtimeMemory()).toEqual([]);
    }
  });

  it("a BigInt, an Infinity and a NaN are dropped; a huge finite number is kept and printed as invalid", () => {
    setHermes({
      js_allocatedBytes: BigInt(5),
      js_heapSize: Number.POSITIVE_INFINITY,
      js_mallocSizeEstimate: 1e300,
    });
    expect(runtimeMemory()).toEqual([["jsmalloc", 1e300]]);
    const lines: string[] = [];
    const spy = jest.spyOn(console, "log").mockImplementation((l: unknown) => {
      lines.push(String(l));
    });
    try {
      traceWarmMemory("keep", 1, 1);
    } finally {
      spy.mockRestore();
    }
    expect(lines).toContain("[sb-debug] warm:rt kind=jsmalloc n=invalid");
  });

  it("frozen objects are read like any other", () => {
    g.HermesInternal = Object.freeze({
      getInstrumentedStats: () => Object.freeze({ js_heapSize: 123 }),
    });
    expect(runtimeMemory()).toEqual([["jsheap", 123]]);
  });
});

describe("traceWarmMemory outside a debug build", () => {
  it("prints nothing and does not read the runtime", () => {
    const stats = jest.fn(() => ({ js_heapSize: 1 }));
    g.HermesInternal = { getInstrumentedStats: stats };
    const d = globalThis as unknown as { __DEV__: boolean };
    const was = d.__DEV__;
    const log = jest.spyOn(console, "log").mockImplementation(() => undefined);
    d.__DEV__ = false;
    try {
      traceWarmMemory("keep", 1, 1);
      expect(log).not.toHaveBeenCalled();
      expect(stats).not.toHaveBeenCalled();
    } finally {
      d.__DEV__ = was;
      log.mockRestore();
    }
  });
});
