// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  cleanStudioName,
  foldNameAscii,
  foldNames,
  foldStudioNames,
} from "../nameFold";

// Ported from NameFoldTest.kt (`nameFold.test.ts` holds the TypeScript-side cases of `foldNameAscii`). Code points are
// built from numbers so the source holds no invisible character.

function chars(...codes: number[]): string {
  return codes.map((it) => String.fromCharCode(it)).join("");
}

describe("NameFold", () => {
  it("foldsOnlyAsciiCapitals", () => {
    expect(foldNameAscii("ABC-XYZ 09")).toBe("abc-xyz 09");
    expect(foldNameAscii("ÉİK")).toBe("ÉİK");
  });

  it("aStudioNameLosesControlsFormatCharactersAndLoneSurrogatesAndTrims", () => {
    expect(
      cleanStudioName(
        "Pix" + chars(0x202e, 0x200b, 7, 0x85, 0xfeff, 0xd800) + "ar",
      ),
    ).toBe("Pixar");
    expect(
      cleanStudioName(" " + chars(0x200b) + "Pixar" + chars(0xdc00) + " "),
    ).toBe("Pixar");
    expect(cleanStudioName(chars(0x202e, 0x200b, 0x2066, 0xfeff))).toBe("");
  });

  // The newer entries of the fixed table: a platform with older Unicode data must strip them too.
  it("aStudioNameLosesTheNewerFormatCharactersFromTheFixedTable", () => {
    const supplementary = chars(0xd80d, 0xdc30);
    expect(cleanStudioName("a" + chars(0x0890, 0x08e2, 0x180e) + "b")).toBe(
      "ab",
    );
    expect(cleanStudioName("a" + supplementary + "b")).toBe("ab");
    expect(cleanStudioName("a" + chars(0x2065) + "b")).toBe(
      "a" + chars(0x2065) + "b",
    );
  });

  it("aStudioNameIsTrimmedOfSpacesNoBreakSpacesAndIdeographicSpacesAtTheEndsOnly", () => {
    const padded =
      chars(0xa0, 0x20, 0x3000) + "A" + chars(0xa0) + "B" + chars(0xa0);
    expect(cleanStudioName(padded)).toBe("A" + chars(0xa0) + "B");
    expect(cleanStudioName(chars(0xa0, 0x3000, 9))).toBe("");
  });

  it("aStudioNameIsTrimmedOfEveryUnicodeSpaceSeparatorAtTheEnds", () => {
    expect(cleanStudioName(chars(0x2003) + "Pixar" + chars(0x2003))).toBe(
      "Pixar",
    );
    expect(
      cleanStudioName(chars(0x2003, 0x2009) + "Pixar" + chars(0x200a)),
    ).toBe(cleanStudioName("Pixar"));
    expect(
      cleanStudioName(
        chars(0x202f, 0x1680) + "Pixar" + chars(0x1680, 0x202f, 0x205f),
      ),
    ).toBe("Pixar");
    const zs = [
      0x20,
      0xa0,
      0x1680,
      0x202f,
      0x205f,
      0x3000,
      ...Array.from({ length: 0x200a - 0x2000 + 1 }, (_, i) => 0x2000 + i),
    ];
    for (const code of zs) {
      const label = `U+${code.toString(16)}`;
      expect([label, cleanStudioName(chars(code) + "A" + chars(code))]).toEqual(
        [label, "A"],
      );
      expect([label, cleanStudioName(chars(code, code))]).toEqual([label, ""]);
    }
  });

  it("aStudioNameOfOnlySpaceSeparatorsIsBlankAndDropped", () => {
    expect(cleanStudioName(chars(0x2003, 0x2003))).toBe("");
    expect(
      foldStudioNames([chars(0x2003), "Pixar", chars(0x202f, 0x1680)]),
    ).toEqual(["pixar"]);
  });

  it("aSpaceSeparatorInTheMiddleOfAStudioNameIsKept", () => {
    const inside = "A" + chars(0x2003, 0x202f, 0x1680, 0xa0) + "B";
    expect(cleanStudioName(chars(0x2003) + inside + chars(0x2003))).toBe(
      inside,
    );
  });

  it("aStudioNameKeepsJoinersAndMapsLineAndTabCharactersToASpace", () => {
    expect(cleanStudioName("A" + chars(0x200d, 0x200c) + "B")).toBe(
      "A" + chars(0x200d, 0x200c) + "B",
    );
    expect(cleanStudioName("A" + chars(9) + "B" + chars(13, 10) + "C")).toBe(
      "A B  C",
    );
    expect(cleanStudioName("A" + chars(0x2029, 0x2028) + "B")).toBe("A  B");
  });

  it("aStudioNameKeepsAWellFormedSurrogatePairAndIsIdempotent", () => {
    const pair = "x" + chars(0xd83c, 0xdfac) + "y";
    expect(cleanStudioName(pair)).toBe(pair);
    const once = cleanStudioName(" A" + chars(0x200b, 9) + "B ");
    expect(cleanStudioName(once)).toBe(once);
  });

  it("aTextWithNoCapitalIsReturnedAsItIs", () => {
    const text = "comedy";
    expect(foldNameAscii(text)).toBe(text);
  });

  it("foldedNamesKeepOrderAndTheListWhenNothingChanges", () => {
    expect(foldNames(["comedy", "Sci-Fi", "X"])).toEqual([
      "comedy",
      "sci-fi",
      "x",
    ]);
    const plain = ["a", "b"];
    expect(foldNames(plain)).toBe(plain);
    expect(foldNames([])).toEqual([]);
  });
});
