// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { ExampleFiles } from "../../testing/exampleFiles";
import {
  PLACEHOLDER_ID,
  libraryJson,
  minimalRules,
  readOk,
  source,
  textOf,
  withField,
} from "../../testing/rulesSupport";
import { readRulesText, type RulesResult } from "../reader";
import { fillerMode } from "../types";
import { writeRules } from "../writer";

// Ported from UnsupportedKindTest.kt.

function unsupported(
  text: string,
): Extract<RulesResult, { kind: "unsupported" }> {
  const result = readRulesText(text);
  if (result.kind !== "unsupported") {
    throw new Error(`expected Unsupported, got ${JSON.stringify(result)}`);
  }
  return result;
}

function orderingOf(mode: string): Record<string, unknown> {
  return withField(minimalRules(), "ordering", { mode });
}

function fillerOf(mode: string): Record<string, unknown> {
  const filler = { mode, source: libraryJson() };
  return withField(minimalRules(), "filler", filler);
}

function playlist(): Record<string, unknown> {
  return source("playlist", { id: PLACEHOLDER_ID });
}

describe("UnsupportedKind", () => {
  it("anUnknownSourceKindIsUnsupportedNotDropped", () => {
    const text = textOf(
      withField(minimalRules(), "sources", [libraryJson(), playlist()]),
    );
    const result = unsupported(text);
    expect(result.rules).toBeNull();
    expect(result.reason.includes("playlist")).toBe(true);
  });

  it("anUnknownKindInAnExclusionIsUnsupported", () => {
    unsupported(
      textOf(
        withField(minimalRules(), "exclusions", [
          source("mood", { name: "Calm" }),
        ]),
      ),
    );
  });

  it("anUnknownOrderingModeIsUnsupported", () => {
    unsupported(textOf(orderingOf("weighted")));
    unsupported(textOf(orderingOf("SHUFFLE")));
    unsupported(textOf(orderingOf("Rotation")));
  });

  it("anUnknownFillerModeIsUnsupported", () => {
    unsupported(textOf(fillerOf("pad-to-grid")));
    unsupported(textOf(fillerOf("weekly")));
  });

  it("anUnknownKindInAFillerSourceIsUnsupported", () => {
    const filler = { mode: "none", source: playlist() };
    unsupported(textOf(withField(minimalRules(), "filler", filler)));
  });

  it("everyFillerModeButNoneIsUnsupportedButStillRead", () => {
    const names = [
      "filler-pad-to-grid.json",
      "filler-tag-source.json",
      "filler-between-every-n.json",
      "full.json",
    ];
    for (const name of names) {
      const result = unsupported(ExampleFiles.valid.get(name) as string);
      expect([name, result.rules === null]).toEqual([name, false]);
      expect([name, result.reason.includes("filler")]).toEqual([name, true]);
    }
  });

  it("fillerNoneIsSupportedAndAnEveryIsKeptAndIgnored", () => {
    const filler = { mode: "none", every: 5 };
    const rules = readOk(textOf(withField(minimalRules(), "filler", filler)));
    expect(rules.filler?.every).toBe(5);
    expect(fillerMode(rules)).toBe("none");
    expect(writeRules(rules).includes('"every": 5')).toBe(true);
  });

  it("aMalformedFileIsInvalidEvenWhenItAlsoHasAnUnknownKind", () => {
    const text = textOf(
      withField(
        withField(minimalRules(), "sources", [
          source("playlist", { id: PLACEHOLDER_ID }),
        ]),
        "seed",
        "007",
      ),
    );
    expect(readRulesText(text).kind).toBe("invalid");
  });

  it("theInvalidExamplesAreRejectedAsTheDocumentSays", () => {
    const unsupportedKinds = new Set([
      "unknown-source-kind.json",
      "ordering-mode-upper-case.json",
      "filler-mode-kebab-case.json",
      "v3-feature-in-v2.json",
    ]);
    for (const [name, text] of ExampleFiles.invalid) {
      const result = readRulesText(text);
      expect([name, result.kind]).toEqual([
        name,
        unsupportedKinds.has(name) ? "unsupported" : "invalid",
      ]);
    }
  });
});
