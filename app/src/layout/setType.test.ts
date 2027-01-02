import { SET_FONT_FILES, SET_TYPE_SCALE, setFontFor, setRole } from "./setType";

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

  it("draws Fire's sp as two design pixels, scaled by the window width", () => {
    expect(setRole("label", 1920)).toEqual({
      fontFamily: "PlusJakartaSans-Medium",
      fontSize: 24,
    });
    expect(setRole("infoTitle", 960)).toEqual({
      fontFamily: "Jost-Bold",
      fontSize: 24,
    });
  });
});
