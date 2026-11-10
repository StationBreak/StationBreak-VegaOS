import { foldNameAscii } from "../nameFold";

describe("foldNameAscii", () => {
  test("folds only the ASCII capitals", () => {
    expect(foldNameAscii("Animation")).toBe("animation");
    expect(foldNameAscii("ABCxyz-09")).toBe("abcxyz-09");
  });

  test("leaves every other character alone", () => {
    // The Kelvin sign (U+212A) and the Turkish dotted capital I (U+0130) must not fold, as toLowerCase would.
    expect(foldNameAscii("K")).toBe("K");
    expect(foldNameAscii("İ")).toBe("İ");
    expect(foldNameAscii("Crème BRûLÉE")).toBe("crème brûlÉe");
  });

  test("passes a surrogate pair through whole", () => {
    expect(foldNameAscii("A🎬B")).toBe("a🎬b");
  });

  test("does no trimming and no normalisation", () => {
    expect(foldNameAscii(" Ab ")).toBe(" ab ");
    expect(foldNameAscii("é")).toBe("é");
  });
});
