import {
  decodeTheme,
  withAlpha,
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
      line: "#3D3832",
      focusText: "#1C1B19",
      nowLine: "#E8642C",
      nowRailAlpha: 0.35,
      markTint: null,
      textPrimary: "#F3EEE3",
      textSecondary: "#B3AB9D",
      focusFill: "#E8642C",
      sheet: "#262320",
    });
    expect(GUIDE_COLORS.light).toMatchObject({
      page: "#F5F1E7",
      card: "#E6DFD0",
      line: "#D2CFC6",
      focusText: "#F3EEE3",
      nowLine: "#AE400C",
      nowRailAlpha: 0.6,
      markTint: "#1C1B19",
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

  describe("contrast (WCAG 2.x relative luminance)", () => {
    const channel = (v: number) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    };
    const ratio = (a: string, b: string) => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };

    it("the focus ring holds 3:1 on the page and on a card or sheet in both themes (a ring is a shape, not text)", () => {
      for (const theme of ["dark", "light"] as const) {
        const c = GUIDE_COLORS[theme];
        for (const ground of [c.page, c.card, c.sheet]) {
          expect(ratio(c.focusFill, ground)).toBeGreaterThanOrEqual(3);
        }
      }
    });

    it("the text on the focus fill holds 4.5:1, and the focus ring (the primary text colour) holds 3:1 on the page, a card and the sheet, in both themes", () => {
      for (const theme of ["dark", "light"] as const) {
        const c = GUIDE_COLORS[theme];
        expect(ratio(c.focusText, c.focusFill)).toBeGreaterThanOrEqual(4.5);
        for (const ground of [c.page, c.card, c.sheet]) {
          expect(ratio(c.textPrimary, ground)).toBeGreaterThanOrEqual(3);
        }
      }
    });

    it("every text role holds 4.5:1 on the page, and primary and secondary text on a card or sheet, in both themes", () => {
      for (const theme of ["dark", "light"] as const) {
        const c = GUIDE_COLORS[theme];
        for (const text of [
          c.textPrimary,
          c.textSecondary,
          c.highlight,
          c.error,
        ]) {
          expect(ratio(text, c.page)).toBeGreaterThanOrEqual(4.5);
        }
        for (const ground of [c.card, c.sheet]) {
          for (const text of [c.textPrimary, c.textSecondary, c.sectionFlag]) {
            expect(ratio(text, ground)).toBeGreaterThanOrEqual(4.5);
          }
        }
      }
    });
  });

  it("withAlpha takes only #RRGGBB, and keeps the alpha between 0 and 1", () => {
    for (const bad of [
      "",
      "#FFF",
      "1C1B19",
      "#1C1B1",
      "#1C1B19FF",
      "rgb(1,2,3)",
      "#GGGGGG",
    ]) {
      expect(() => withAlpha(bad, 0.5)).toThrow(RangeError);
    }
    expect(withAlpha("#1c1b19", 0.5)).toBe("rgba(28, 27, 25, 0.5)");
    expect(withAlpha("#1C1B19", 2)).toBe("rgba(28, 27, 25, 1)");
    expect(withAlpha("#1C1B19", -1)).toBe("rgba(28, 27, 25, 0)");
  });

  it("writes a palette colour as a translucent rgba (a scrim or a panel over the picture)", () => {
    expect(withAlpha("#1C1B19", 0.82)).toBe("rgba(28, 27, 25, 0.82)");
    expect(withAlpha("#F5F1E7", 0.5)).toBe("rgba(245, 241, 231, 0.5)");
  });
});
