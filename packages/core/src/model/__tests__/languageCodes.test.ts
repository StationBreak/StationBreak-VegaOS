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
