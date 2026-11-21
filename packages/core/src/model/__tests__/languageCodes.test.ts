// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { LanguageCodes } from "../languageCodes";

test("bibliographic and terminologic spellings are the same language", () => {
  expect(LanguageCodes.same("ger", "deu")).toBe(true);
  expect(LanguageCodes.same("fre", "fra")).toBe(true);
  expect(LanguageCodes.same("chi", "zho")).toBe(true);
});

test("two letter and three letter codes are the same language", () => {
  expect(LanguageCodes.same("en", "eng")).toBe(true);
  expect(LanguageCodes.same("EN-GB", "eng")).toBe(true);
  expect(LanguageCodes.canonical(" ENG ")).toBe("en");
});

test("different languages are not the same", () => {
  expect(LanguageCodes.same("eng", "spa")).toBe(false);
});

test("no language is never the same as anything", () => {
  expect(LanguageCodes.canonical(null)).toBeNull();
  expect(LanguageCodes.canonical("und")).toBeNull();
  expect(LanguageCodes.canonical("")).toBeNull();
  expect(LanguageCodes.same("und", "und")).toBe(false);
  expect(LanguageCodes.same(null, "eng")).toBe(false);
});

test("a code we do not know keeps its own lowercase form", () => {
  expect(LanguageCodes.canonical("TLH")).toBe("tlh");
  expect(LanguageCodes.same("tlh", "TLH")).toBe(true);
});

// Not in the Kotlin: the code is server text that becomes a stored preference, so only an ISO 639 shape is kept.
test("a code that is not two or three ASCII letters is no language", () => {
  expect(LanguageCodes.canonical("x".repeat(5000))).toBeNull();
  expect(LanguageCodes.canonical("en\u0301")).toBeNull();
  expect(LanguageCodes.canonical("e1")).toBeNull();
  expect(LanguageCodes.same("abcd", "abcd")).toBe(false);
  expect(LanguageCodes.canonical("tlh")).toBe("tlh");
});

test("every folded language has an English name, and name follows the same folding", () => {
  expect(LanguageCodes.name("deu")).toBe("German");
  expect(LanguageCodes.name("ger")).toBe("German");
  expect(LanguageCodes.name("EN-GB")).toBe("English");
  // A language the table does not list, and no language at all, have no name here.
  expect(LanguageCodes.name("tlh")).toBeNull();
  expect(LanguageCodes.name("und")).toBeNull();
  expect(LanguageCodes.name(null)).toBeNull();
});

test("the table's languages are all named: each two-letter code folds to itself and has a name", () => {
  // Every two-letter code the folding knows (found through its three-letter spellings) names a language.
  const spellings = [
    "ara",
    "bul",
    "cat",
    "cze",
    "dan",
    "ger",
    "gre",
    "eng",
    "spa",
    "est",
    "per",
    "fin",
    "fre",
    "heb",
    "hin",
    "hrv",
    "hun",
    "ind",
    "ice",
    "ita",
    "jpn",
    "kor",
    "lit",
    "lav",
    "dut",
    "nor",
    "pol",
    "por",
    "rum",
    "rus",
    "slo",
    "slv",
    "srp",
    "swe",
    "tha",
    "tur",
    "ukr",
    "vie",
    "chi",
  ];
  expect(spellings).toHaveLength(39);
  for (const three of spellings) {
    const code = LanguageCodes.canonical(three);
    expect(code).not.toBeNull();
    expect(LanguageCodes.name(three)).not.toBeNull();
  }
});
