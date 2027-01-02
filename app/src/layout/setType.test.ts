import {
  SET_FONT_FILES,
  SET_TABULAR,
  SET_TYPE_SCALE,
  setFontFor,
  setRole,
} from "./setType";

// Fire's SetType and TypeScale (core/ui at cf592f27).

describe("the set's type", () => {
  it("has a file for each face at each weight", () => {
    const names: string[] = [];
    for (const face of ["Jost", "PlusJakartaSans"] as const) {
      for (const weight of ["400", "500", "600", "700", "800"] as const) {
        names.push(setFontFor(face, weight));
      }
    }
    expect(names.sort()).toEqual(Object.keys(SET_FONT_FILES).sort());
    expect(setFontFor("Jost", "800")).toBe("Jost-ExtraBold");
  });

  it("has a floor of 12 for labels and a minimum of 14 for sentences, as Fire's TypeScaleTest", () => {
    expect(SET_TYPE_SCALE).toEqual({ floor: 12, subLine: 13, min: 14 });
  });

  it("draws each role in Fire's face, weight and sp, two design pixels to the sp", () => {
    // At 1920 a design pixel is a dp, so each size is twice Fire's sp.
    const roles = (
      [
        "infoTitle",
        "settingsTitle",
        "livePrimary",
        "sentence",
        "subLine",
        "label",
      ] as const
    ).map((role) => {
      const { fontFamily, fontSize } = setRole(role, 1920);
      return [role, fontFamily, fontSize];
    });
    expect(roles).toEqual([
      ["infoTitle", "Jost-Bold", 48],
      ["settingsTitle", "Jost-Bold", 44],
      ["livePrimary", "PlusJakartaSans-SemiBold", 32],
      ["sentence", "PlusJakartaSans-Medium", 28],
      ["subLine", "PlusJakartaSans-Medium", 26],
      ["label", "PlusJakartaSans-Medium", 24],
    ]);
    expect(setRole("label", 960).fontSize).toBe(12);
  });

  it("holds digits to one width, as Fire's SetType.TABULAR", () => {
    expect(SET_TABULAR).toEqual({ fontVariant: ["tabular-nums"] });
  });
});
