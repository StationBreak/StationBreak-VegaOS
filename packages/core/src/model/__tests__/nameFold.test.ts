import { cleanStudioName, foldNameAscii } from "../nameFold";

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

  test("changes each of the 128 ASCII characters as A-Z folding does", () => {
    for (let code = 0; code < 128; code++) {
      const c = String.fromCharCode(code);
      const folded =
        code >= 65 && code <= 90 ? String.fromCharCode(code + 32) : c;
      expect(foldNameAscii(c)).toBe(folded);
    }
  });

  test("passes a surrogate pair through whole", () => {
    expect(foldNameAscii("A🎬B")).toBe("a🎬b");
  });

  test("does no trimming and no normalisation", () => {
    expect(foldNameAscii(" Ab ")).toBe(" ab ");
    expect(foldNameAscii("é")).toBe("é");
  });
});

describe("cleanStudioName", () => {
  test("hands back a name with nothing to clean", () => {
    expect(cleanStudioName("")).toBe("");
    expect(cleanStudioName("Warner Bros. ~")).toBe("Warner Bros. ~");
  });

  test.each([
    [" A24", "A24"],
    ["A24 ", "A24"],
    [" ", ""],
    ["A\t24", "A 24"],
    ["A\u007f24", "A24"],
    ["A\u200b24", "A24"],
    ["A\u001f24", "A24"],
    ["\u00a0Pixar\u3000", "Pixar"],
    ["Ciné", "Ciné"],
  ])("still cleans %j", (from, to) => {
    expect(cleanStudioName(from)).toBe(to);
  });
});
