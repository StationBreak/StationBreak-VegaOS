// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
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
import { RULES_LIMITS, codePoints } from "../vocabulary";

// Ported from InputLimitsTest.kt.

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function invalid(text: string): Extract<RulesResult, { kind: "invalid" }> {
  const result = readRulesText(text);
  if (result.kind !== "invalid") {
    throw new Error(`expected Invalid, got ${result.kind}`);
  }
  return result;
}

function expectOk(text: string): void {
  expect(readRulesText(text).kind).toBe("ok");
}

/** Wraps a number in `levels` lists. It sits inside the top-level object, so it adds `levels` to the depth. */
function nested(levels: number): unknown {
  let text = "0";
  for (let index = 0; index < levels; index++) text = `[${text}]`;
  return JSON.parse(text) as unknown;
}

function sources(count: number): unknown[] {
  return Array.from({ length: count }, () => libraryJson());
}

// Builds a file by hand so a JSON escape such as \\ud800 reaches the reader as written.
function file(name: string, extraKey = "note"): string {
  return (
    `{"formatVersion":1,"seed":"1","${extraKey}":1,"name":"${name}",` +
    `"sources":[{"type":"library","id":"${PLACEHOLDER_ID}"}],` +
    `"timing":{"broadcastDay":{"utcOffsetMinutes":0}}}`
  );
}

function withNote(value: string): string {
  return (
    `{"formatVersion":1,"seed":"1","sources":[{"type":"library","id":"${PLACEHOLDER_ID}"}],` +
    `"timing":{"broadcastDay":{"utcOffsetMinutes":0}},"note":${value}}`
  );
}

const EMOJI = "\u{1F600}";

describe("InputLimits", () => {
  it("aFileJustUnderTheSizeLimitIsRead", () => {
    const base = textOf(withField(minimalRules(), "note", ""));
    const padding = RULES_LIMITS.MAX_BYTES - byteLength(base);
    const text = textOf(withField(minimalRules(), "note", "x".repeat(padding)));
    expect(byteLength(text)).toBe(RULES_LIMITS.MAX_BYTES);
    expectOk(text);
  });

  it("aFileOverTheSizeLimitFailsPlainly", () => {
    const base = textOf(withField(minimalRules(), "note", ""));
    const padding = RULES_LIMITS.MAX_BYTES - byteLength(base) + 1;
    const result = invalid(
      textOf(withField(minimalRules(), "note", "x".repeat(padding))),
    );
    expect(result.reason.includes("256 KiB")).toBe(true);
  });

  it("theSizeIsCountedInBytesNotCharacters", () => {
    // Each emoji is 4 bytes and 2 UTF-16 units, so this is well under the limit in characters and over it in bytes.
    const text = textOf(
      withField(
        minimalRules(),
        "note",
        EMOJI.repeat(RULES_LIMITS.MAX_BYTES / 4),
      ),
    );
    invalid(text);
  });

  it("aNewerVersionFileOverTheSizeLimitIsStillInvalid", () => {
    invalid(
      `{"formatVersion":2,"note":"${"x".repeat(RULES_LIMITS.MAX_BYTES)}"}`,
    );
  });

  it("nestingAtTheLimitIsReadAndOneMoreFails", () => {
    const atLimit = textOf(
      withField(minimalRules(), "note", nested(RULES_LIMITS.MAX_DEPTH - 1)),
    );
    expectOk(atLimit);
    const over = invalid(
      textOf(withField(minimalRules(), "note", nested(RULES_LIMITS.MAX_DEPTH))),
    );
    expect(over.reason.includes("nested")).toBe(true);
  });

  it("aVeryDeepFileFailsPlainlyWithoutCrashing", () => {
    invalid("[".repeat(100_000) + "]".repeat(100_000));
    invalid('{"formatVersion":2,"a":' + "[".repeat(50_000));
  });

  it("bracketsInsideStringsDoNotCountAsNesting", () => {
    const text = textOf(
      withField(
        minimalRules(),
        "note",
        "[".repeat(100) + '{\\"' + "]".repeat(100),
      ),
    );
    expectOk(text);
  });

  it("aSourceListAtTheLimitIsReadAndOneMoreFails", () => {
    const atLimit = withField(
      minimalRules(),
      "sources",
      sources(RULES_LIMITS.MAX_LIST_ENTRIES),
    );
    expectOk(textOf(atLimit));
    invalid(
      textOf(
        withField(
          minimalRules(),
          "sources",
          sources(RULES_LIMITS.MAX_LIST_ENTRIES + 1),
        ),
      ),
    );
  });

  it("anExclusionListAtTheLimitIsReadAndOneMoreFails", () => {
    const atLimit = withField(
      minimalRules(),
      "exclusions",
      sources(RULES_LIMITS.MAX_LIST_ENTRIES),
    );
    expectOk(textOf(atLimit));
    invalid(
      textOf(
        withField(
          minimalRules(),
          "exclusions",
          sources(RULES_LIMITS.MAX_LIST_ENTRIES + 1),
        ),
      ),
    );
  });

  it("aChannelNameIsCountedInCodePoints", () => {
    expectOk(textOf(withField(minimalRules(), "name", EMOJI.repeat(100))));
    invalid(textOf(withField(minimalRules(), "name", EMOJI.repeat(101))));
    invalid(textOf(withField(minimalRules(), "name", "")));
    expectOk(textOf(withField(minimalRules(), "name", "a".repeat(100))));
    invalid(textOf(withField(minimalRules(), "name", "a".repeat(101))));
  });

  it("aSourceNameIsCountedInCodePoints", () => {
    function genre(name: string): string {
      const list = [source("genre", { name })];
      return textOf(withField(minimalRules(), "sources", list));
    }
    expectOk(genre(EMOJI.repeat(256)));
    invalid(genre(EMOJI.repeat(257)));
    invalid(genre(""));
  });

  it("anUnpairedSurrogateMakesTheFileInvalid", () => {
    invalid(file("a\\ud800b"));
    invalid(file("a\\udc00b"));
    invalid(file("\\ud83d"));
    invalid(file("\\ude00\\ud83d"));
    invalid(file("ok", "\\ud800"));
  });

  it("anEscapedBackslashBeforeTheClosingQuoteEndsTheString", () => {
    // The text is ["\\"] repeated inside lists: the string ends at the quote after \\, so the next ] counts.
    const inner = '"\\\\"';
    const atLimit = withNote(
      "[".repeat(RULES_LIMITS.MAX_DEPTH - 1) +
        inner +
        "]".repeat(RULES_LIMITS.MAX_DEPTH - 1),
    );
    expectOk(atLimit);
    const over = withNote(
      "[".repeat(RULES_LIMITS.MAX_DEPTH) +
        inner +
        "]".repeat(RULES_LIMITS.MAX_DEPTH),
    );
    invalid(over);
    expectOk(withNote('["\\\\",["\\\\"]]'));
  });

  it("anUnpairedSurrogateInsideAnExtraFieldIsInvalid", () => {
    invalid(withNote('[["\\ud800"]]'));
    invalid(withNote('{"deep":{"\\udc00":1}}'));
    expectOk(withNote('[["\\ud83d\\ude00"]]'));
  });

  it("aPairOfSurrogateEscapesIsOneCharacter", () => {
    expect(readOk(file("\\ud83d\\ude00")).name).toBe("\uD83D\uDE00");
    expect(codePoints(readOk(file("\\ud83d\\ude00")).name ?? "")).toBe(1);
  });
});
