import {
  decodeTheme,
  GUIDE_COLORS,
  GUIDE_THEME_KEY,
  GUIDE_THEME_LABELS,
  GuideThemeSetting,
  nextTheme,
} from "./guideTheme";

// Fire's GuideTheme and GuideColors (core/ui at 94c4c413).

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

describe("the appearance", () => {
  it("has Fire's words, Dark and Light", () => {
    expect(GUIDE_THEME_LABELS).toEqual({ dark: "Dark", light: "Light" });
  });

  it("reads Light only from exactly 'light': a missing, unknown or odd value is Dark", () => {
    expect(decodeTheme("light")).toBe("light");
    for (const v of [null, "dark", "Light", "LIGHT", "", " light", "paper"]) {
      expect(decodeTheme(v)).toBe("dark");
    }
  });

  it("cycles Dark, Light, Dark", () => {
    expect(nextTheme("dark")).toBe("light");
    expect(nextTheme("light")).toBe("dark");
  });

  it("is Fire's palette: the warm-ink Dark and the paper Light", () => {
    expect(GUIDE_COLORS.dark).toMatchObject({
      page: "#1C1B19",
      card: "#262320",
      textPrimary: "#F3EEE3",
      textSecondary: "#B3AB9D",
      focusFill: "#E8642C",
      sheet: "#262320",
    });
    expect(GUIDE_COLORS.light).toMatchObject({
      page: "#F5F1E7",
      card: "#E6DFD0",
      textPrimary: "#1C1B19",
      textSecondary: "#5E5850",
      focusFill: "#AE400C",
      sheet: "#FBF8F1",
    });
  });

  describe("the stored choice", () => {
    it("loads Dark when nothing is stored, and what was saved after a save, under its own plain key", async () => {
      const { store, kv } = memory();
      const setting = new GuideThemeSetting(kv);
      expect(await setting.load()).toBe("dark");
      expect(await setting.save("light")).toBe(true);
      expect(store.value).toBe("light");
      expect(GUIDE_THEME_KEY).toBe("stationbreak.guidetheme.v1");
      expect(await new GuideThemeSetting(kv).load()).toBe("light");
    });

    it("a store that fails reads as Dark and saves as false, and never throws", async () => {
      const { store, kv } = memory("light");
      store.fail = true;
      const setting = new GuideThemeSetting(kv);
      expect(await setting.load()).toBe("dark");
      expect(await setting.save("light")).toBe(false);
    });
  });
});
