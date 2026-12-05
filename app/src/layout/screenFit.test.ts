import {
  decodeFit,
  nextFit,
  OVERSCAN,
  SCREEN_FIT_KEY,
  SCREEN_FIT_LABELS,
  safeInsets,
  ScreenFitSetting,
} from "./screenFit";

// Fire's ScreenFit (core/ui ScreenFit.kt, ScreenLayout.kt at 94c4c413): Safe keeps 5% in from every edge, Edge 1.5%.

const memory = (initial: string | null = null) => {
  const store = { value: initial, fail: false };
  return {
    store,
    kv: {
      getItem: async () => {
        if (store.fail) throw new Error("synthetic");
        return store.value;
      },
      setItem: async (_k: string, v: string) => {
        if (store.fail) throw new Error("synthetic");
        store.value = v;
      },
      removeItem: async () => undefined,
    },
  };
};

describe("screen fit", () => {
  it("is Safe 5% and Edge 1.5%, in Fire's words", () => {
    expect(OVERSCAN).toEqual({ safe: 0.05, edge: 0.015 });
    expect(SCREEN_FIT_LABELS).toEqual({ safe: "Safe", edge: "Edge" });
  });

  it("reads Edge only from exactly 'edge': a missing, unknown or odd value is Safe", () => {
    expect(decodeFit("edge")).toBe("edge");
    for (const v of [null, "safe", "Edge", "EDGE", "", " edge", "wide", "1"]) {
      expect(decodeFit(v)).toBe("safe");
    }
  });

  it("cycles Safe, Edge, Safe", () => {
    expect(nextFit("safe")).toBe("edge");
    expect(nextFit("edge")).toBe("safe");
  });

  it("keeps the fraction of the width at the sides and of the height at top and bottom, to whole pixels", () => {
    expect(safeInsets(1920, 1080, "safe")).toEqual({
      left: 96,
      top: 54,
      right: 96,
      bottom: 54,
    });
    expect(safeInsets(1920, 1080, "edge")).toEqual({
      left: 29,
      top: 16,
      right: 29,
      bottom: 16,
    });
  });

  describe("the stored choice", () => {
    it("loads Safe when nothing is stored, and what was saved after a save", async () => {
      const { kv } = memory();
      const setting = new ScreenFitSetting(kv);
      expect(await setting.load()).toBe("safe");
      expect(await setting.save("edge")).toBe(true);
      expect(await new ScreenFitSetting(kv).load()).toBe("edge");
    });

    it("keeps it under its own plain key", async () => {
      const { store, kv } = memory();
      await new ScreenFitSetting(kv).save("edge");
      expect(store.value).toBe("edge");
      expect(SCREEN_FIT_KEY).toBe("stationbreak.screenfit.v1");
    });

    it("a store that fails reads as Safe and saves as false, and never throws", async () => {
      const { store, kv } = memory("edge");
      store.fail = true;
      const setting = new ScreenFitSetting(kv);
      expect(await setting.load()).toBe("safe");
      expect(await setting.save("edge")).toBe(false);
    });
  });
});
